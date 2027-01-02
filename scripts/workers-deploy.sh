#!/bin/sh
# Deploy command for Workers Builds, which only runs it for main (see SEQUOIA.md).
set -eu

cd "$(dirname -- "$0")/.."

# Builds can overlap, so an older one could replace a newer deploy and take new posts offline.
# Cloudflare leaves WORKERS_CI_COMMIT_SHA empty in builds that a deploy hook starts.
current=$(git rev-parse HEAD)
latest=$(git ls-remote https://github.com/hfrdmnk/dominikhofer_me_v3 refs/heads/main)
if [ "${latest%%[!0-9a-f]*}" != "$current" ]; then
    echo "Skipping the deploy: main has a newer commit, which has its own build."
    exit
fi

# Without --force, cf refuses to deploy after any change in the Cloudflare dashboard, such as a new secret.
pnpm run deploy --force

pnpm run db:migrate

curl --fail-with-body --silent --show-error \
    --connect-timeout 10 --max-time 60 \
    --retry 3 --retry-all-errors --retry-delay 10 \
    --request POST \
    --header "Authorization: Bearer $FEDIFY_SYNC_TOKEN" \
    https://dominikhofer.me/ap/sync

./scripts/publish-sequoia.sh --bluesky
