#!/usr/bin/env bash
set -euo pipefail
umask 077

die() { echo "$*" >&2; exit 1; }

cd "$HOME/task-management-release"
exec 9>release.lock
flock -x 9

command=${1:?Missing origin command}
case "$command" in
  good|pending)
    if [[ -f "$command" ]]; then cat "$command"; fi
    exit 0
    ;;
  environment)
    cat environment
    exit 0
    ;;
esac

sha=${2:?Missing release SHA}
digest=${3:?Missing image digest}
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || die 'Invalid release SHA.'
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || die 'Invalid image digest.'
export RELEASE_IMAGE="task-management-release:digest-${digest#sha256:}"
compose_file="compose-$sha-${digest#sha256:}.yaml"
migration=task-management-release-migration
compose_args=(--project-name task-management-release --env-file runtime.env -f "$compose_file")
db_ca_args=()
if [[ -r db-ca.pem ]]; then
  compose_args+=(-f db-ca.compose.yaml)
  db_ca_args=(--mount "type=bind,source=$PWD/db-ca.pem,target=/run/task-db-ca.pem,readonly"
    --env NODE_EXTRA_CA_CERTS=/run/task-db-ca.pem)
  cat > db-ca.compose.yaml <<'YAML'
services:
  migrate: &with_ca
    environment:
      NODE_EXTRA_CA_CERTS: /run/task-db-ca.pem
    volumes:
      - ./db-ca.pem:/run/task-db-ca.pem:ro
  web: *with_ca
  worker: *with_ca
YAML
fi

compose() {
  docker compose "${compose_args[@]}" "$@"
}

require_image() {
  [[ "$(docker image inspect --format '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}}' "$RELEASE_IMAGE")" == "$digest $sha" ]] ||
    die 'Origin image does not match the verified release.'
}

require_pending() {
  [[ -f pending && "$(cat pending)" == "$sha $digest" ]] || die 'Origin release journal does not match the candidate.'
}

finish_migration() {
  local status
  if docker container inspect "$migration" >/dev/null 2>&1; then
    status=$(docker wait "$migration") || die 'Could not wait for the migration.'
    [[ "$status" =~ ^[0-9]+$ ]] || die 'Could not determine the migration result.'
    docker rm "$migration" >/dev/null || die 'Could not remove the finished migration container.'
    printf '%s\n' "$status"
  else
    echo 0
  fi
}

verify_containers() {
  local web worker
  web=$(compose ps --quiet web)
  worker=$(compose ps --quiet worker)
  [[ -n "$web" && "$(docker inspect --format '{{.Image}} {{.State.Health.Status}}' "$web")" == "$digest healthy" ]] ||
    die 'The expected web image is not ready.'
  [[ -n "$worker" && "$(docker inspect --format '{{.Image}} {{.State.Running}}' "$worker")" == "$digest true" ]] ||
    die 'The expected worker image is not running.'
}

start_services() {
  compose up --wait --wait-timeout 120 --no-build --pull never --no-deps web worker
  verify_containers
}

case "$command" in
  load)
    docker load
    docker image tag "$digest" "$RELEASE_IMAGE"
    require_image
    ;;
  prepare)
    require_image
    cat > "$compose_file.tmp"
    mv "$compose_file.tmp" "$compose_file"
    [[ -r runtime.env && -r verifier.env && -x backup-before-release ]] || die 'Origin runtime, verifier, or backup hook is missing.'
    compose config --quiet
    app_origin=${4:?Missing public origin}
    [[ "$(compose config --format json | jq -r '.services.web.environment.APP_ORIGIN')" == "$app_origin" ]] ||
      die 'Origin APP_ORIGIN differs from the public deployment hostname.'
    ;;
  assets)
    require_image
    container=$(docker create "$RELEASE_IMAGE")
    trap 'docker rm "$container" >/dev/null' EXIT
    docker cp "$container:/app/.next/static/." -
    ;;
  begin)
    require_image
    [[ ! -e pending ]] || die 'An interrupted release must be reconciled before deploying.'
    [[ "$(finish_migration)" == 0 ]] || die 'A previous migration failed and needs operator review.'
    printf '%s %s\n' "$sha" "$digest" > pending.tmp
    mv pending.tmp pending
    ;;
  apply)
    require_pending
    require_image
    ./backup-before-release "$sha"
    compose run --detach --no-deps --pull never --name "$migration" migrate
    [[ "$(finish_migration)" == 0 ]] || die 'Migration failed. Inspect the database migration state on the origin host.'
    start_services
    ;;
  restore)
    require_image
    finish_migration >/dev/null
    start_services
    ;;
  worker)
    verify_containers
    worker=$(compose ps --quiet worker)
    for ((attempt = 0; attempt < 12; attempt++)); do
      if docker logs --since 50s "$worker" 2>&1 | grep -F WORKER_HEARTBEAT >/dev/null; then
        verify_containers
        compose exec -T worker npm run ops:status -- --strict
        exit 0
      fi
      sleep 5
    done
    die 'The expected worker did not emit a recent heartbeat.'
    ;;
  smoke|cleanup)
    require_image
    app_origin=${4:?Missing public origin}
    [[ "$app_origin" =~ ^https://[a-z0-9.-]+$ ]] || die 'Invalid public origin.'
    mode=--authenticated
    if [[ "$command" == cleanup ]]; then mode=--cleanup-expired; fi
    docker run --rm --network task-management-release_default --env-file verifier.env \
      "${db_ca_args[@]}" --env "APP_ORIGIN=$app_origin" --env "GITHUB_SHA=$sha" \
      "$RELEASE_IMAGE" npm run smoke:deploy -- "$mode"
    ;;
  commit)
    require_pending
    pages_id=${4:?Missing Pages deployment ID}
    [[ "$pages_id" =~ ^[0-9a-f-]{36}$ ]] || die 'Invalid Pages deployment ID.'
    printf '%s %s %s\n' "$sha" "$digest" "$pages_id" > good.tmp
    mv good.tmp good
    rm pending
    ;;
  clear-pending)
    require_pending
    rm pending
    ;;
  *) die 'Unknown origin command.' ;;
esac
