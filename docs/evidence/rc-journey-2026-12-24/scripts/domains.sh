#!/bin/bash
# Release candidate: both production-domain configurations on the integrated build, one disposable local PostgreSQL
# database, scripted test client (not Claude), fictional sample only. Stops only the server it started.
set -u
S=/tmp/claude-0/-home-user-atlas-proposal-engine/e624e16a-b99c-5976-b0eb-e82db954cc07/scratchpad; A=$S/rc-acc
export PATH=/opt/node24/bin:$PATH NODE_PATH=/opt/node22/lib/node_modules
P=3996; L=http://rc-atlas.localhost:$P; N=http://rc-strat.localhost:$P
DB=postgres://stratovell_test@127.0.0.1:55432/stratovell_rc_domains
psql -h 127.0.0.1 -p 55432 -U stratovell_test -d postgres -qc "drop database if exists stratovell_rc_domains" -qc "create database stratovell_rc_domains"
KEYS="k1:$(openssl rand -base64 32)"
R="node $A/dd/rehearse.cjs"; : > $A/dd/results.jsonl; rm -rf $A/dd/secret
stop() { $A/stop.sh int > /dev/null; sleep 2; }
start() { # <log> [ORIGINS]
  ( cd $S/wt-int && env STRATOVELL_CONNECTOR=1 STRATOVELL_PUBLIC_ORIGIN=$L ${2:+STRATOVELL_PUBLIC_ORIGINS=$2} DATABASE_URL=$DB STRATOVELL_CREDENTIAL_KEYS=$KEYS npx next start -p $P > $A/out/$1.txt 2>&1 & )
  for i in $(seq 1 60); do curl -s -o /dev/null --noproxy '*' http://127.0.0.1:$P/ && break; sleep 1; done
}
(cd $S/wt-int && DATABASE_URL=$DB npm run -s hosted:migrate)
echo "== 1. production today: both addresses (stratovell.vercel.app primary, atlas-proposal-engine.vercel.app legacy)"
start dom-dual "$N,$L"; export RUN=dual
$R meta $L $L; $R meta $N $N
$R host $L evil.localhost:$P 421; $R host $L "rc-strat.localhost.evil.localhost:$P" 421; $R host $L "evil@rc-strat.localhost:$P" 421
$R connect $L legacy; $R connect $N new
$R probe legacy $L ok; $R probe new $N ok; $R probe legacy $N 401; $R probe new $L 401
$R refresh new $N ok; $R probe new $N ok; $R refresh new $L invalid_grant
$R owner legacy $L 1; $R owner new $N 1
stop
echo "== 2. the single-address configuration (STRATOVELL_PUBLIC_ORIGINS unset: legacy address only)"
start dom-single; export RUN=single
$R meta $L $L; $R meta $N $L
$R probe legacy $L ok; $R probe new $L 401; $R probe new $N 401 $L
stop
node -e 'const r=require("fs").readFileSync(process.argv[1],"utf8").trim().split("\n").map(JSON.parse);const f=r.filter(x=>!x.pass);console.log(`TOTAL ${r.length-f.length} of ${r.length} passed`);f.forEach(x=>console.log("FAILED",x.run,x.name,x.detail))' $A/dd/results.jsonl
