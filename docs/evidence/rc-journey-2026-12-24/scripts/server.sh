#!/bin/bash
# usage: server.sh <int|main> <port> <host> <db>   starts one build on <host>.localhost:<port> with a fresh database
# stratovell_rc_<db> on the disposable local PostgreSQL (127.0.0.1:55432). Scripted test mode, recorded security data,
# connector on, a random credential key that is never printed.
S=/tmp/claude-0/-home-user-atlas-proposal-engine/e624e16a-b99c-5976-b0eb-e82db954cc07/scratchpad; A=$S/rc-acc
export PATH=/opt/node24/bin:$PATH
w=$1; port=$2; host=$3; db=stratovell_rc_${4//-/_}
DB=postgres://stratovell_test@127.0.0.1:55432/$db
psql -h 127.0.0.1 -p 55432 -U stratovell_test -d postgres -qc "drop database if exists $db" -qc "create database $db" || exit 1
cd $S/wt-$w; DATABASE_URL=$DB npm run -s hosted:migrate > $A/out/migrate-$4.txt 2>&1 || { echo migrate failed; exit 1; }
K="t1:$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("base64"))')"
COPILOT_MODE=test STRATOVELL_SECURITY_DATA=recorded STRATOVELL_CONNECTOR=1 STRATOVELL_PUBLIC_ORIGIN=http://$host.localhost:$port DATABASE_URL=$DB STRATOVELL_CREDENTIAL_KEYS="$K" nohup npx next start -p $port > $A/out/server-$4.txt 2>&1 &
for i in $(seq 1 60); do curl -s -o /dev/null --noproxy '*' http://127.0.0.1:$port/ && break; sleep 1; done
echo "up $host:$port; $(tail -1 $A/out/migrate-$4.txt)"
