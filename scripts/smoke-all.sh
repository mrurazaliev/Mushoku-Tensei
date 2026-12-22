#!/bin/sh
# Same checks as `npm run smoke`, split over three browsers.
cd "$(dirname "$0")/.." || exit 1
pids=""
for set in "1 6" "2 5" "3 4"; do node scripts/smoke.mjs $set "$@" & pids="$pids $!"; done
rc=0; for p in $pids; do wait "$p" || rc=1; done; exit $rc
