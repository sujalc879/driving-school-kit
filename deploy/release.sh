#!/usr/bin/env bash
# What .github/workflows/deploy.yml does, step by step:
#   release.sh allowed   only a commit of main whose tests passed, or an earlier version
#   release.sh images    build and upload the images, or find those of an earlier version
#   release.sh start     let the server run this version, and wait for its answer
#   release.sh visit     open the API and the web app from outside
# A version is the number of the deployment and the commit, for example 12-<40 letters>.
set -euo pipefail
cd "$(dirname "$0")/.."

fail() {
  echo "::error::$*"
  exit 1
}
# Everybody can read the log of a public repository. GitHub shows *** for each hidden value.
fetch_settings() {
  local name value
  settings=$(mktemp)
  trap 'rm -f "$settings"' EXIT
  aws ssm get-parameter --name "$SETTINGS_NAME" --query Parameter.Value --output text > "$settings" ||
    fail "Could not read the settings from AWS"
  # The last line may have no line break.
  while IFS='=' read -r name value || [ -n "$name" ]; do
    case $name in
      "" | APP_ENV | AWS_REGION | *_DRIVER) ;;
      *) [ -z "$value" ] || echo "::add-mask::$value" ;;
    esac
  done < "$settings"
}
setting() { sed -n "s/^$1=//p" "$settings"; }
newest() { [ "$VERSION" = "$GITHUB_RUN_NUMBER-$GITHUB_SHA" ]; }

allowed() {
  local passed
  [ "$GITHUB_REF" = refs/heads/main ] || fail "Only the branch main can be deployed"
  [[ $VERSION =~ ^[0-9]{1,6}-[0-9a-f]{40}$ ]] ||
    fail "This is not a version. Copy it from the title of an earlier deployment"
  if ! newest; then
    echo "Going back to an earlier version"
    return
  fi
  passed=$(gh api --method GET "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs" \
    -f head_sha="$GITHUB_SHA" -f branch=main -f event=push -f status=success --jq .total_count)
  [ "$passed" -gt 0 ] || fail "The tests of this commit have not passed. See the workflow CI"
}

images() {
  local name registry missing=()
  registry=$(setting REGISTRY)
  for name in api worker web; do
    aws ecr describe-images --repository-name "${registry#*/}/$name" \
      --image-ids "imageTag=$VERSION" > /dev/null 2>&1 || missing+=("$name")
  done
  if [ ${#missing[@]} -eq 0 ]; then
    echo "The images of this version are ready"
    return
  fi
  newest || fail "AWS keeps the last ten versions, and this one is gone"
  aws ecr get-login-password |
    docker login --username AWS --password-stdin "${registry%%/*}" > /dev/null
  export REGISTRY=$registry APP_RELEASE=$VERSION BUILDX_NO_DEFAULT_ATTESTATIONS=1
  for name in APP_ENV API_HOST EXPO_PUBLIC_SENTRY_DSN EXPO_PUBLIC_SUPPORT_CONTACT; do
    export "$name=$(setting "$name")"
  done
  docker compose -f docker/build.yml build "${missing[@]}"
  docker compose -f docker/build.yml push --quiet "${missing[@]}"
}

start() {
  local run server status=Pending
  server=$(setting SERVER)
  run=$(aws ssm send-command --document-name "$(setting DEPLOY_DOCUMENT)" \
    --instance-ids "$server" --parameters "version=$VERSION" --timeout-seconds 120 \
    --query Command.CommandId --output text) || fail "AWS does not reach the server. Is it paused?"
  ask() {
    aws ssm get-command-invocation --command-id "$run" --instance-id "$server" \
      --query "$1" --output text
  }
  # The server gets 25 minutes. Ask every five seconds.
  for _ in $(seq 330); do
    sleep "${PAUSE:-5}"
    status=$(ask Status 2> /dev/null) || continue
    case $status in Pending | InProgress | Delayed) ;; *) break ;; esac
  done
  # The server writes only what everybody may read.
  ask StandardOutputContent
  [ "$status" = Success ] ||
    fail "The server did not finish. Connect to it and run: sudo driving-school details"
}

visit() {
  local address
  for address in "$(setting API_HOST)/health" "$(setting APP_HOST)/"; do
    # The first certificate can take a few minutes.
    curl --fail --silent --output /dev/null --max-time 10 \
      --retry "${TRIES:-24}" --retry-delay "${PAUSE:-5}" --retry-all-errors "https://$address" ||
      fail "The version runs, but it can't be opened from outside. Are both DNS records right?"
  done
  echo "The API and the web app answer"
}

case "${1:-}" in
  allowed) allowed ;;
  images | start | visit)
    fetch_settings
    "$1"
    ;;
  *)
    sed -n '2,7s/^# \{0,1\}//p' "$0"
    exit 2
    ;;
esac
