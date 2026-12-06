#!/usr/bin/env bash
set -euo pipefail
umask 077

die() { echo "$*" >&2; exit 1; }

sha=${GITHUB_SHA:?}
project=${PAGES_PROJECT:?}
origin=${APP_ORIGIN:?}
environment=${RELEASE_ENVIRONMENT:?}
account=${CLOUDFLARE_ACCOUNT_ID:?}
host=${ORIGIN_SSH_HOST:?}
user=${ORIGIN_SSH_USER:?}
[[ "$sha" =~ ^[0-9a-f]{40}$ && "$account" =~ ^[0-9a-f]{32}$ ]] || die 'Invalid release identity or Cloudflare account ID.'
[[ "$origin" =~ ^https://[a-z0-9.-]+$ && "$project" =~ ^[a-z0-9][a-z0-9-]*$ ]] || die 'Invalid public origin or Pages project.'
[[ "$host" =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ && "$user" =~ ^[a-z_][a-z0-9_-]*$ ]] || die 'Invalid SSH host or user.'
case "$environment" in
  production) [[ "$project" == task-management-hiamshiba ]] || die 'Unexpected production Pages project.' ;;
  staging) [[ "$project" != task-management-hiamshiba ]] || die 'Staging requires a separate Pages project.' ;;
  *) die 'Unknown release environment.' ;;
esac

work=$(mktemp -d "$RUNNER_TEMP/release.XXXXXX")
evidence="$RUNNER_TEMP/release-evidence"
mkdir -p "$evidence" "$work/pages/_next/static" "$work/new-assets"
printf '%s\n' "${ORIGIN_SSH_KEY:?}" > "$work/ssh-key"
printf '%s\n' "${ORIGIN_SSH_KNOWN_HOSTS:?}" > "$work/ssh-known-hosts"
unset ORIGIN_SSH_KEY
ssh_command=(ssh -F /dev/null -T -i "$work/ssh-key" -o IdentitiesOnly=yes -o BatchMode=yes
  -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$work/ssh-known-hosts"
  -o GlobalKnownHostsFile=/dev/null -o ConnectTimeout=15 -o ServerAliveInterval=15
  -o ServerAliveCountMax=3 "$user@$host")

remote() {
  "${ssh_command[@]}" "$@"
}

remote_release() {
  # Every argument comes from a validated release identifier, origin, or fixed command name.
  remote "bash \"\$HOME/task-management-release/origin-$sha.sh\" $*"
}

api_url="https://api.cloudflare.com/client/v4/accounts/$account/pages/projects/$project"
pages_api() {
  curl --disable --silent --show-error --fail --max-time 30 -X "$1" \
    -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN:?}" "$api_url${2:-}" |
    jq -ec 'select(.success == true) | .result'
}

await_pages() {
  local filter=$1 expected=$2 project_result
  for ((attempt = 0; attempt < 10; attempt++)); do
    if project_result=$(pages_api GET) && [[ "$(jq -r "$filter // empty" <<< "$project_result")" == "$expected" ]]; then
      printf '%s\n' "$project_result"
      return 0
    fi
    sleep 5
  done
  return 1
}

assert_main_head() {
  local current
  current=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq '.object.sha') || die 'Unable to verify the current main head.'
  if [[ "$current" != "$sha" ]]; then
    echo 'Skipped because main advanced before rollout.' | tee -a "$GITHUB_STEP_SUMMARY"
    exit 0
  fi
}

asset_manifest() {
  (cd "$1" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum)
}

verify_asset() {
  local path=${1#./} checksum=$2 encoded_path served
  encoded_path=$(node -e 'process.stdout.write(process.argv[1].split("/").map(encodeURIComponent).join("/"))' -- "$path")
  served=$(curl --silent --show-error --fail --retry 2 --max-time 20 "$origin/_next/static/$encoded_path" | sha256sum)
  [[ "${served%% *}" == "$checksum" ]]
}

stage=configuration
attempted=false
previous_sha=''
previous_digest=''
previous_pages=''
pages_id=
rollback=not-needed

rollback_release() {
  local actual
  remote_release restore "$previous_sha" "$previous_digest" || return 1
  actual=$(pages_api GET | jq -r '.canonical_deployment.id // empty') || return 1
  if [[ "$actual" != "$previous_pages" ]]; then
    pages_api POST "/deployments/$previous_pages/rollback" >/dev/null || return 1
  fi
  await_pages .canonical_deployment.id "$previous_pages" >/dev/null || return 1
  curl --silent --show-error --fail --max-time 20 "$origin/api/ready" |
    jq -e '.status == "ready"' >/dev/null || return 1
  remote_release worker "$previous_sha" "$previous_digest" || return 1
  if [[ "$stage" == pages-upload && "$actual" == "$previous_pages" && -z "$pages_id" ]]; then
    echo 'Pages upload outcome is uncertain. Confirm the production alias before clearing the origin journal.' >&2
    return 1
  fi
  remote_release clear-pending "$sha" "$digest"
}

finish() {
  local status=$? committed
  trap - EXIT
  set +e
  if [[ "$status" != 0 && "$attempted" == true ]]; then
    committed=$(remote_release good)
    if [[ -n "$pages_id" && "$committed" == "$sha $digest $pages_id" ]]; then
      rollback=already-committed
    elif [[ -n "$previous_pages" ]] && rollback_release; then
      rollback=restored
    else
      rollback=operator-required
    fi
  fi
  if [[ "$status" != 0 ]]; then
    printf 'Release failed at %s. Rollback status %s.\n' "$stage" "$rollback" | tee -a "$GITHUB_STEP_SUMMARY"
  fi
  rm -f "$work/ssh-key" "$work/ssh-known-hosts"
  exit "$status"
}
trap finish EXIT

assert_main_head
project_result=$(pages_api GET)
jq -e --arg host "${origin#https://}" '
  .source == null and .production_branch == "main" and
  (.subdomain == $host or ((.domains // []) | index($host) != null)) and
  (.deployment_configs.production.compatibility_flags | index("global_fetch_strictly_public") != null) and
  (.deployment_configs.production.compatibility_date >= "2024-11-11")
' <<< "$project_result" >/dev/null || die 'Configure the Direct Upload project, canonical hostname, and required production compatibility settings.'

stage='origin-preparation'
remote "umask 077; mkdir -p \"\$HOME/task-management-release\"; cat > \"\$HOME/task-management-release/origin-$sha.sh.tmp\" && mv \"\$HOME/task-management-release/origin-$sha.sh.tmp\" \"\$HOME/task-management-release/origin-$sha.sh\"" < deploy/origin.sh
[[ "$(remote_release environment)" == "$environment" ]] || die 'SSH origin is assigned to a different release environment.'
[[ -z "$(remote_release pending)" ]] || die 'An interrupted release must be reconciled before deploying.'
prior=$(remote_release good)
if [[ -n "$prior" ]]; then
  read -r previous_sha previous_digest previous_pages <<< "$prior"
  [[ "$previous_sha" =~ ^[0-9a-f]{40}$ && "$previous_digest" =~ ^sha256:[0-9a-f]{64}$ && "$previous_pages" =~ ^[0-9a-f-]{36}$ ]] || die 'Invalid last verified origin release record.'
fi
[[ "$(jq -r '.canonical_deployment.id // empty' <<< "$project_result")" == "$previous_pages" ]] || die 'Pages and the last verified origin release disagree. Reconcile them before deploying.'
if [[ "$previous_sha" == "$sha" ]]; then
  echo 'This commit is already the active verified release.' | tee -a "$GITHUB_STEP_SUMMARY"
  exit 0
fi

image="task-management-release:$sha"
digest=$(docker image inspect --format '{{.Id}}' "$image")
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || die 'Invalid candidate image digest.'
{
  printf '### %s release\n\n' "$environment"
  printf -- "- Commit \`%s\`\n- Image config digest \`%s\`\n- Public URL %s\n" "$sha" "$digest" "$origin"
  printf -- "- Rollback commit \`%s\`\n- Rollback image config digest \`%s\`\n- Rollback Pages deployment \`%s\`\n" "${previous_sha:-none}" "${previous_digest:-none}" "${previous_pages:-none}"
} | tee "$evidence/release.md" >> "$GITHUB_STEP_SUMMARY"
docker image save "$image" | gzip -1 | remote_release load "$sha" "$digest"
remote_release prepare "$sha" "$digest" "$origin" < compose.production.yaml

stage=pages-packaging
if [[ -n "$previous_sha" ]]; then
  remote_release assets "$previous_sha" "$previous_digest" | tar -x -C "$work/pages/_next/static"
  asset_manifest "$work/pages/_next/static" > "$work/prior-assets.sha256"
fi
remote_release assets "$sha" "$digest" | tar -x -C "$work/new-assets"
asset_manifest "$work/new-assets" > "$work/current-assets.sha256"
[[ -s "$work/current-assets.sha256" ]] || die 'The release image contains no Next.js static assets.'
cp -a "$work/new-assets/." "$work/pages/_next/static/"
if [[ -s "$work/prior-assets.sha256" ]]; then
  (cd "$work/pages/_next/static" && sha256sum --check --quiet "$work/prior-assets.sha256") ||
    die 'The new build overwrites a prior immutable asset with different content.'
fi
cp deploy/pages/_worker.js "$work/pages/_worker.js"
printf '<!doctype html><title>Not Found</title>\n' > "$work/pages/404.html"
printf '%s\n' "$sha" > "$work/pages/_next/static/release-$sha.txt"
if [[ -n "$previous_sha" ]]; then
  printf '%s\n' "$previous_sha" > "$work/pages/_next/static/release-$previous_sha.txt"
fi
asset_manifest "$work/pages" > "$evidence/pages-assets.sha256"

stage='origin-rollout'
assert_main_head
remote_release begin "$sha" "$digest"
attempted=true
remote_release apply "$sha" "$digest"

stage=pages-upload
"$RUNNER_TEMP/wrangler/node_modules/.bin/wrangler" pages deploy "$work/pages" \
  --project-name="$project" --branch=main --commit-hash="$sha" --commit-dirty=false
project_result=$(await_pages .canonical_deployment.deployment_trigger.metadata.commit_hash "$sha")
pages_id=$(jq -er '.canonical_deployment | select(.environment == "production" and .latest_stage.status == "success" and .uses_functions == true) | .id' <<< "$project_result")
[[ "$pages_id" =~ ^[0-9a-f-]{36}$ && "$pages_id" != "$previous_pages" ]] || die 'Unable to confirm the new Pages deployment.'
printf -- "- Pages deployment \`%s\`\n" "$pages_id" | tee -a "$evidence/release.md" >> "$GITHUB_STEP_SUMMARY"

stage=public-assets
marker="release-$sha.txt"
checksum=$(sha256sum < "$work/pages/_next/static/$marker")
verify_asset "$marker" "${checksum%% *}"
read -r checksum path < "$work/current-assets.sha256"
verify_asset "$path" "$checksum"
if [[ -s "$work/prior-assets.sha256" ]]; then
  read -r checksum path < "$work/prior-assets.sha256"
  verify_asset "$path" "$checksum"
fi

stage=authenticated-smoke
remote_release smoke "$sha" "$digest" "$origin" | tee "$evidence/smoke.json"
stage=worker-progress
remote_release worker "$sha" "$digest" | tee "$evidence/worker-status.txt"
stage=recording
remote_release commit "$sha" "$digest" "$pages_id"
printf '\nPublic assets, authenticated smoke and cleanup, and worker checks passed.\n' | tee -a "$evidence/release.md" >> "$GITHUB_STEP_SUMMARY"
