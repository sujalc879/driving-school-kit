#!/usr/bin/env bash
# Runs the product on this server. GitHub's Deploy button calls "deploy". For everything else,
# open the server with Session Manager in the AWS console and type:
#   sudo driving-school status             what is running
#   sudo driving-school admin <email>      create a company admin, or reset one
#   sudo driving-school check              prove that database, jobs, files and PDF work
#   sudo driving-school count [host]       how much this, or a restored, database holds
#   sudo driving-school logs [name]        the last lines of api, worker, web or redis
#   sudo driving-school test-report        let the API and the worker send a test error
#   sudo driving-school renew <secret>...  replace secrets and start again with the new ones
#   sudo driving-school stop               stop the product and keep its data
#   sudo driving-school restart            read all settings again and start with them
#   sudo driving-school details            everything about the last deployment
# Each version brings its own copy of this file inside the API image.
set -euo pipefail
umask 077

here=$(dirname "$(readlink -f "$0")")
version=$(basename "$here")
home=$(dirname "$here")
made_here=(DATABASE_OWNER_PASSWORD DATABASE_USER_PASSWORD DATABASE_ADMIN_PASSWORD
  JWT_ACCESS_SECRET REFRESH_TOKEN_PEPPER DATA_ENCRYPTION_KEY)

# GitHub shows these lines to everybody. They never name a host, an account or a person.
exec 3>&1
details=""
say() {
  printf '%s\n' "$*" >&3
  [ -z "$details" ] || printf '\n== %s\n' "$*"
}
fail() {
  say "STOPPED: $*"
  exit 1
}

# The template writes server.conf: the region, and the name under which the settings are kept.
settings_name=""
# shellcheck source=/dev/null
. "$home/server.conf"
export COMPOSE_PROJECT_NAME=${COMPOSE_PROJECT_NAME:-driving-school}
export COMPOSE_FILE=${COMPOSE_FILE:-$here/docker-compose.prod.yml:$here/compose.aws.yml}
# Settings and secrets stay in memory (/run), only while a command runs, and only for root.
private=$(mktemp -d "${memory:-/run}/driving-school.XXXXXX")
trap 'rm -rf "$private"' EXIT

setting() { sed -n "s/^$1=//p" "$private/settings" | head -n 1; }
secret() { sed -n "s/^$1=//p" "$private/secrets" | head -n 1; }
aws_secret() {
  aws secretsmanager get-secret-value --secret-id "$1" --query SecretString --output text
}
compose() { docker compose --env-file "$private/all" "$@"; }

fetch() {
  aws ssm get-parameter --name "$settings_name" --query Parameter.Value --output text \
    > "$private/settings" || fail "Could not read the settings"
  aws_secret "$(setting SECRETS_ID)" > "$private/secrets" || fail "Could not read the secrets"
}
# Give every missing secret a value, and save it before anything uses it. Nobody has to see or
# type one.
create_missing() {
  local name value
  created=""
  for name in "${made_here[@]}"; do
    [ -z "$(secret "$name")" ] || continue
    value=$(openssl rand -hex 32)
    if [ "$name" = DATA_ENCRYPTION_KEY ]; then value=$(openssl rand -base64 32); fi
    [ ${#value} -ge 44 ] || fail "Could not create a secret"
    printf '%s=%s\n' "$name" "$value" >> "$private/secrets"
    created="$created $name"
  done
}
save_secrets() {
  aws secretsmanager put-secret-value --secret-id "$(setting SECRETS_ID)" \
    --secret-string "file://$private/secrets" > /dev/null || fail "Could not save the secrets"
}
# Everything that docker-compose.prod.yml asks for, in one file.
join() {
  local host=${1:-$(setting DATABASE_HOST)} dsn origin=""
  local rest="@$host:5432/driving_school?sslmode=verify-full&sslrootcert=/etc/ssl/rds-ca.pem"
  dsn=$(setting EXPO_PUBLIC_SENTRY_DSN)
  if [ -n "$dsn" ]; then
    origin=${dsn#*@}
    origin=https://${origin%%/*}
  fi
  {
    cat "$private/settings"
    grep -E '^[A-Z][A-Z0-9_]*=' "$private/secrets"
    printf '%s\n' "APP_RELEASE=$version" "SENTRY_ORIGIN=$origin" \
      "DATABASE_MIGRATE_URL=postgres://app_owner:$(secret DATABASE_OWNER_PASSWORD)$rest" \
      "DATABASE_URL=postgres://app_user:$(secret DATABASE_USER_PASSWORD)$rest" \
      "DATABASE_ADMIN_URL=postgres://app_admin:$(secret DATABASE_ADMIN_PASSWORD)$rest"
  } > "$private/all"
}
load() {
  fetch
  join "$@"
}
start() { compose up --detach --remove-orphans --wait --wait-timeout 180; }

deploy() {
  local previous=""
  if [ -e "$home/current" ]; then previous=$(basename "$(readlink "$home/current")"); fi
  if command -v flock > /dev/null; then
    exec 9> "$home/lock"
    flock --nonblock 9 || fail "Another deployment is running"
  fi
  details=$home/details.log
  exec > "$details" 2>&1
  date

  say "1 of 5  Read settings and secrets"
  fetch
  create_missing
  if [ -n "$created" ]; then save_secrets; fi
  join
  say "2 of 5  Download version $version"
  compose pull --quiet --policy missing api worker web redis || fail "An image is missing"
  say "3 of 5  Prepare the database"
  DATABASE_MASTER_SECRET=$(aws_secret "$(setting MASTER_SECRET_ID)") ||
    fail "Could not read the password of the database server"
  export DATABASE_MASTER_SECRET
  compose run --rm setup || fail "The database could not be prepared. Nothing was replaced"
  unset DATABASE_MASTER_SECRET
  compose run --rm migrate || fail "The database could not be updated. Nothing was replaced"
  say "4 of 5  Check this server"
  compose up --detach --wait redis || fail "Redis does not start"
  compose run --rm check || fail "A check failed. Nothing was replaced"
  if ! compose run --rm keys; then
    [ -z "$previous" ] || fail "The encryption key does not fit the data. Nothing was replaced"
    say "        Careful: some stored secrets need another encryption key"
  fi
  say "5 of 5  Start"
  if ! start; then
    compose ps --all || true
    compose logs --tail 50 || true
    if [ -z "$previous" ] || [ "$previous" = "$version" ]; then
      fail "This version does not start"
    fi
    say "        It does not start. Going back to $previous"
    bash "$home/current/driving-school.sh" back || fail "The previous version does not start either"
    fail "The previous version is running again"
  fi
  ln -sfn "$version" "$home/current"
  [ "$previous" = "$version" ] || tidy "$previous"
  say "Version $version is running"
}
# Keep this version and the one before it. A server has little space.
tidy() {
  local folder name registry
  registry=$(setting REGISTRY)
  for folder in "$home"/[0-9]*-*/; do
    name=$(basename "$folder")
    if [ ! -d "$folder" ] || [ "$name" = "$version" ] || [ "$name" = "$1" ]; then continue; fi
    rm -rf "$folder"
    docker image rm "$registry/api:$name" "$registry/worker:$name" "$registry/web:$name" || true
  done
}

renew() {
  local name key=""
  [ $# -gt 0 ] || fail "Name one or more of: ${made_here[*]}"
  for name in "$@"; do
    case " ${made_here[*]} " in *" $name "*) ;; *) fail "Unknown secret: $name" ;; esac
    if [ "$name" = DATA_ENCRYPTION_KEY ]; then key=yes; fi
  done
  if [ -n "$key" ] && [ $# -gt 1 ]; then fail "Renew DATA_ENCRYPTION_KEY on its own"; fi
  fetch
  for name in "$@"; do
    sed "/^$name=/d" "$private/secrets" > "$private/kept"
    mv "$private/kept" "$private/secrets"
  done
  create_missing
  if [ -n "$key" ]; then
    # Whatever still needs the old key would be lost. Find out before the new one is saved.
    join
    compose run --rm keys || fail "Nothing was changed. First reset those admins"
  fi
  save_secrets
  deploy
}

command=${1:-}
[ $# -eq 0 ] || shift
case $command in
  deploy)
    [ "${1:-}" = "$version" ] || fail "This copy belongs to version $version"
    deploy
    ;;
  restart) deploy ;;
  stop)
    load
    compose stop web api worker redis
    ;;
  renew) renew "$@" ;;
  back)
    load
    start
    ;;
  status)
    echo "Version $version"
    docker ps --all --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME" \
      --format 'table {{.Label "com.docker.compose.service"}}\t{{.Status}}'
    ;;
  admin)
    load
    compose run --rm admin "$@"
    ;;
  check)
    load
    compose run --rm check
    compose run --rm keys
    ;;
  count)
    load "${1:-}"
    compose run --rm check count
    ;;
  logs)
    load
    compose logs --no-log-prefix --tail 500 "$@"
    ;;
  test-report)
    load
    compose kill --signal SIGUSR2 api worker
    ;;
  details) cat "$home/details.log" ;;
  *)
    sed -n '2,14s/^# \{0,1\}//p' "$here/driving-school.sh"
    exit 2
    ;;
esac
