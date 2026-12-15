#!/bin/bash
# usage: launch-run.sh <worktree-to-serve> <dbname> <script.cjs> <outDir> <device>
# Local only: a throwaway Postgres database, a fresh credential key per run, no Copilot mode and no security-data mode
# (so the launch default applies: OpenFIGI identifiers only for candidates, SEC never asked). Needs `npm run build` first.
set -u
WT=$1; DB=$2; SCRIPT=$3; OUTD=$4; DEV=$5
S=${TMPDIR:-/tmp}
export PATH=/opt/node24/bin:$PATH
psql -h 127.0.0.1 -p 55432 -U stratovell_test -d postgres -c "drop database if exists $DB" >/dev/null
psql -h 127.0.0.1 -p 55432 -U stratovell_test -d postgres -c "create database $DB" >/dev/null
(cd $WT && npx tsx docs/evidence/sharing-experience-2026-12-12/migrate.mts postgres://stratovell_test@127.0.0.1:55432/$DB)
fuser -k 3979/tcp 2>/dev/null
cd $WT
PUPPETEER_EXECUTABLE_PATH=/opt/pw-browsers/chromium STRATOVELL_CONNECTOR=1 STRATOVELL_PUBLIC_ORIGIN=http://proposal.localhost:3979 DATABASE_URL=postgres://stratovell_test@127.0.0.1:55432/$DB STRATOVELL_CREDENTIAL_KEYS=k1:$(openssl rand -base64 32) npx next start -p 3979 > $S/p8-server-$DB.log 2>&1 &
for i in $(seq 1 60); do curl -s -o /dev/null http://127.0.0.1:3979/ && break; sleep 1; done
NODE_PATH=/opt/node22/lib/node_modules node $SCRIPT $OUTD $DEV
RC=$?
fuser -k 3979/tcp 2>/dev/null
echo "RUN_EXIT=$RC"
