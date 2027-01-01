#!/bin/sh
# Deploy command for Workers Builds, which only runs it for main (see SEQUOIA.md).
set -eu

cd "$(dirname -- "$0")/.."

# Builds can overlap, so an older one could replace a newer deploy and take new posts offline.
latest=$(git ls-remote https://github.com/hfrdmnk/dominikhofer_me_v3 refs/heads/main)
if [ "${latest%%[!0-9a-f]*}" != "$WORKERS_CI_COMMIT_SHA" ]; then
    echo "Skipping the deploy: main has a newer commit, which has its own build."
    exit
fi

pnpm run deploy

# After the deploy, because the first deploy creates the database.
pnpm run db:migrate

curl --fail-with-body --silent --show-error \
    --connect-timeout 10 --max-time 60 \
    --retry 3 --retry-all-errors --retry-delay 10 \
    --request POST \
    --header "Authorization: Bearer $FEDIFY_SYNC_TOKEN" \
    https://dominikhofer.me/ap/sync

./scripts/publish-sequoia.sh --bluesky
