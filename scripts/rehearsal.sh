#!/usr/bin/env bash
# Rehearse production on your own computer: the same images and the same server script as on a
# real server. Stand-ins replace AWS, WhatsApp and push are simulated, and nothing is sent.
#   pnpm rehearsal up                       build the images and deploy them, as on a server
#   pnpm rehearsal admin you@example.test   create the first admin
#   pnpm rehearsal logs [name]              show what the programs write
#   pnpm rehearsal broken                   deploy a version that can't start: the old one stays
#   pnpm rehearsal <command>                any command of deploy/server/driving-school.sh
#   pnpm rehearsal down                     remove the containers, their data and the secrets
# Then open https://app.ds.localhost. The certificate is home-made, so the browser warns once.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
folder=$root/.data/rehearsal
server=$folder/server
registry=driving-school-rehearsal
version=1-$(git rev-parse HEAD)

# Every rehearsal gets passwords and a certificate of its own.
prepare() {
  [ ! -f "$server/server.conf" ] || return 0
  mkdir -p "$folder/certificates" "$folder/aws" "$server"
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
  # AWS also picks signs that mean something in an address or a shell.
  local master
  master="$(openssl rand -hex 12)#\$x&%?(+=:!*"
  umask 077
  printf '{"username":"ds_master","password":"%s"}\n' "$master" > "$folder/aws/master"
  echo "# Values appear here with the first deployment." > "$folder/aws/secrets"
  cat > "$folder/aws/settings" <<SETTINGS
APP_ENV=rehearsal
APP_HOST=app.ds.localhost
API_HOST=api.ds.localhost
CADDY_OPTION=local_certs
REGISTRY=$registry
DATABASE_HOST=postgres
MASTER_SECRET_ID=master
SECRETS_ID=secrets
STORAGE_DRIVER=local
STORAGE_LOCAL_DIR=/files
WHATSAPP_DRIVER=fake
PUSH_DRIVER=fake
SENTRY_DSN=${SENTRY_DSN:-}
EXPO_PUBLIC_SENTRY_DSN=${EXPO_PUBLIC_SENTRY_DSN:-}
ROOT_PASSWORD=$(openssl rand -hex 24)
MASTER_PASSWORD='$master'
SETTINGS
  cat > "$server/server.conf" <<CONF
settings_name=settings
memory='$folder'
export PATH='$root/docker/rehearsal':"\$PATH"
export COMPOSE_PROJECT_NAME=driving-school-rehearsal
export COMPOSE_FILE='$root/docker-compose.prod.yml:$root/docker/rehearsal/compose.yml'
CONF
}
# The same steps as in the document that AWS runs on the server (deploy/aws.yaml).
deploy() {
  mkdir -p "$server/$1"
  docker run --rm --entrypoint tar "$registry/api:$1" -c -C deploy . | tar -x -C "$server/$1"
  bash "$server/$1/driving-school.sh" deploy "$1" && return
  echo "--- details"
  tail -n 60 "$server/details.log"
  return 1
}

case "${1:-}" in
  up)
    prepare
    REGISTRY=$registry APP_RELEASE=$version APP_ENV=rehearsal API_HOST=api.ds.localhost \
      docker compose -f docker/build.yml build
    deploy "$version"
    echo "Ready: https://app.ds.localhost (first create an admin: pnpm rehearsal admin <email>)"
    ;;
  broken)
    broken=2-0000000000000000000000000000000000000000
    printf 'FROM %s\nCMD ["false"]\n' "$registry/api:$version" |
      docker build --quiet --tag "$registry/api:$broken" - > /dev/null
    docker tag "$registry/worker:$version" "$registry/worker:$broken"
    docker tag "$registry/web:$version" "$registry/web:$broken"
    if deploy "$broken" > "$folder/broken.log"; then
      echo "The broken version was accepted" && exit 1
    fi
    sed '/^--- details/,$d' "$folder/broken.log"
    bash "$server/current/driving-school.sh" status
    ;;
  down)
    containers=$(docker ps --all --quiet --filter label=com.docker.compose.project=$registry)
    [ -z "$containers" ] || echo "$containers" | xargs docker rm --force > /dev/null
    for kind in volume network; do
      docker $kind ls --quiet --filter label=com.docker.compose.project=$registry |
        while read -r name; do docker $kind rm "$name" > /dev/null; done
    done
    rm -rf "$folder"
    ;;
  "")
    sed -n '2,11s/^# \{0,1\}//p' "$0"
    exit 2
    ;;
  *) bash "$server/current/driving-school.sh" "$@" ;;
esac
