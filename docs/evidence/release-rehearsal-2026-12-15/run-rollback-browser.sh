#!/bin/bash
# Runs the four rollback browser phases, swapping the server behind rollback.localhost:3990.
S=/tmp/claude-0/-home-user-atlas-proposal-engine/e624e16a-b99c-5976-b0eb-e82db954cc07/scratchpad
export PATH=/opt/node24/bin:$PATH
OUT=$S/rehearsal/rollback-out; PROF=$S/rehearsal/rollback-profile
mkdir -p $OUT $PROF
SCRIPT=$S/wt-rel/docs/evidence/release-rehearsal-2026-12-15/rollback-browser.cjs
for phase in released-1 release-1 released-2 release-2; do
  case $phase in released-*) WT=$S/wt-main;; *) WT=$S/wt-rel;; esac
  (cd $WT && exec npx next start -p 3990 -H 127.0.0.1 > $S/rehearsal/rollback-server-$phase.log 2>&1) &
  PID=$!
  for i in $(seq 1 60); do curl -s -o /dev/null http://127.0.0.1:3990/ && break; sleep 1; done
  NODE_PATH=/opt/node22/lib/node_modules node $SCRIPT $phase $OUT $PROF; echo "PHASE $phase EXIT=$?"
  for p in $(pgrep -f next-server); do [ "$(readlink /proc/$p/cwd)" = "$WT" ] && kill $p; done; kill $PID 2>/dev/null; wait $PID 2>/dev/null
  for i in $(seq 1 20); do curl -s -o /dev/null http://127.0.0.1:3990/ || break; sleep 1; done
done
echo ROLLBACK_DONE
