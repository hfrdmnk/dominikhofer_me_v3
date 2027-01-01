#!/bin/sh
# Build command for Workers Builds (see SEQUOIA.md).
set -eu

cd "$(dirname -- "$0")/.."

pnpm test

# Publishing only runs on main, so that other branches only build a preview.
if [ "${WORKERS_CI_BRANCH:-}" = main ]; then
    ./scripts/publish-sequoia.sh
fi

pnpm run build
