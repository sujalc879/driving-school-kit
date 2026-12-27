#!/usr/bin/env bash
# Rehearse production on your own computer: the same images, compose file and commands as on a
# real server. Stand-ins replace AWS, WhatsApp and push are simulated, and nothing is sent.
#   pnpm rehearsal up                       build, prepare the database, migrate, start, check
#   pnpm rehearsal admin you@example.test   create the first admin
#   pnpm rehearsal logs [name]              show what the programs write
#   pnpm rehearsal compose ...              any other docker compose command
#   pnpm rehearsal down                     remove the containers, their data and the secrets
# Then open https://app.ds.localhost. The certificate is home-made, so the browser warns once.
set -euo pipefail
cd "$(dirname "$0")/.."
folder=.data/rehearsal
settings=$folder/settings.env

compose() {
  docker compose --project-name driving-school-rehearsal --project-directory . \
    --env-file "$settings" -f docker-compose.prod.yml -f docker/rehearsal/compose.yml "$@"
}
run() { compose run --rm "$@"; }

# Every rehearsal gets secrets of its own. On AWS, deploy/server/deploy.sh makes them.
prepare() {
  [ -f "$settings" ] && return
  mkdir -p "$folder/certificates"
  (
    cd "$folder/certificates"
    openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=Rehearsal authority" \
      -keyout authority.key -out authority.pem
    openssl req -newkey rsa:2048 -nodes -subj "/CN=postgres" -keyout server.key -out server.csr
    printf 'subjectAltName=DNS:postgres' > names.txt
    openssl x509 -req -in server.csr -CA authority.pem -CAkey authority.key -CAcreateserial \
      -days 30 -extfile names.txt -out server.crt
  ) 2> /dev/null
  chmod 644 "$folder/certificates/authority.pem"
  local word='openssl rand -hex 24'
  local database='@postgres:5432/driving_school?sslmode=verify-full&sslrootcert=/etc/ssl/rds-ca.pem'
  local master; master=$($word)
  umask 077
  cat > "$settings" <<SETTINGS
IMAGE_API=driving-school-rehearsal/api
IMAGE_WORKER=driving-school-rehearsal/worker
IMAGE_WEB=driving-school-rehearsal/web
APP_ENV=rehearsal
APP_RELEASE=rehearsal
APP_HOST=app.ds.localhost
API_HOST=api.ds.localhost
CADDY_OPTION=local_certs
SENTRY_DSN=
SENTRY_ORIGIN=
ROOT_PASSWORD=$($word)
MASTER_PASSWORD=$master
DATABASE_MASTER_URL=postgres://ds_master:$master${database/driving_school/postgres}
DATABASE_MIGRATE_URL=postgres://app_owner:$($word)$database
DATABASE_URL=postgres://app_user:$($word)$database
DATABASE_ADMIN_URL=postgres://app_admin:$($word)$database
JWT_ACCESS_SECRET=$($word)
REFRESH_TOKEN_PEPPER=$($word)
DATA_ENCRYPTION_KEY=$(openssl rand -base64 32)
STORAGE_DRIVER=local
STORAGE_LOCAL_DIR=/files
WHATSAPP_DRIVER=fake
PUSH_DRIVER=fake
SETTINGS
}

case "${1:-}" in
  up)
    prepare
    compose build api worker web
    compose up --detach --wait postgres
    run setup
    run migrate
    compose up --detach --wait --wait-timeout 120 web api worker redis
    run check
    echo "Ready: https://app.ds.localhost (first create an admin: pnpm rehearsal admin <email>)"
    ;;
  admin) shift; run admin "$@" ;;
  logs) shift; compose logs --no-log-prefix "$@" ;;
  compose) shift; compose "$@" ;;
  down)
    if [ -f "$settings" ]; then compose down --volumes --remove-orphans; fi
    rm -rf "$folder"
    ;;
  *) sed -n '2,10p' "$0"; exit 2 ;;
esac
