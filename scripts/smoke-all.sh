#!/bin/sh
# Every check, two browsers at a time.  usage: npm run build && npm run check
cd "$(dirname "$0")/.." || exit 1
rc=0
pair() { sh -c "$1" & a=$!; sh -c "$2" & b=$!; wait $a || rc=1; wait $b || rc=1; }
pair "node scripts/smoke.mjs 1 2 3" "node scripts/smoke.mjs 4 5 6"
pair "node scripts/foes.mjs roam && node scripts/walk.mjs" "node scripts/foes.mjs fight"
node scripts/mend.mjs || rc=1
[ $rc = 0 ] && echo "ALL PASS" || echo "SOMETHING FAILED"
exit $rc
