#!/bin/bash
# usage: run.sh <device> <dbN> — starts the PR 4 build on pr4.localhost:3994 with its own PGlite db, runs accept.cjs, and
# answers the c1 gate with the scripted connector. Stops only the server it started.
S=/tmp/claude-0/-home-user-atlas-proposal-engine/e624e16a-b99c-5976-b0eb-e82db954cc07/scratchpad; A=$S/pr4-acc
export PATH=/opt/node24/bin:$PATH
dev=$1; db=$2
rm -f $A/claude/go-c1 $A/claude/waiting-c1.json
cd $S/wt-pr4
node node_modules/.pr4acc/prepare-db.mjs $A/$db > $A/migrate-$db.txt 2>&1 || { echo migrate failed; exit 1; }
COPILOT_MODE=test STRATOVELL_SECURITY_DATA=recorded STRATOVELL_CONNECTOR=1 STRATOVELL_PUBLIC_ORIGIN=http://pr4.localhost:3994 DATABASE_URL=pglite:$A/$db STRATOVELL_CREDENTIAL_KEYS="r1:$(cat $S/pr2-acc/secret/ck)" nohup npx next start -p 3994 > $A/server-$db.txt 2>&1 &
spid=$!
for i in $(seq 1 60); do curl -s -o /dev/null --noproxy '*' http://127.0.0.1:3994/ && break; sleep 1; done
cd $A
(while [ ! -f claude/waiting-c1.json ]; do sleep 1; done; ./claude-gate.sh c1 > claude/gate-c1-$dev.txt 2>&1) &
gpid=$!
DEVICE=$dev NO_PROXY='*' no_proxy='*' node accept.cjs > out/run-$dev.txt 2>&1
kill $gpid 2>/dev/null
# Stop only this run's server: the next-server whose working directory is the PR 4 worktree.
for p in $(pgrep -f next-server); do [ "$(readlink /proc/$p/cwd)" = "$S/wt-pr4" ] && kill $p; done
kill $spid 2>/dev/null
grep -E "^(PASS|FAIL|CRASH|DONE)" out/run-$dev.txt | grep -v "^PASS" ; grep -c "^PASS" out/run-$dev.txt
