#!/bin/bash
# Release rehearsal: released code (507048f) and release code against one isolated local PostgreSQL database.
S=/tmp/claude-0/-home-user-atlas-proposal-engine/e624e16a-b99c-5976-b0eb-e82db954cc07/scratchpad
export PATH=/opt/node24/bin:$PATH
PG=postgres://stratovell_test@127.0.0.1:55432
EV=$S/wt-rel/docs/evidence/release-rehearsal-2026-12-15
psql $PG/postgres -qc 'drop database if exists rehearsal_rel' -c 'create database rehearsal_rel' || exit 1
mv -f $S/rehearsal/state.json $S/p8-old/state.json.$$ 2>/dev/null
cp $EV/phaseA-released.test.ts.txt $S/wt-main/tests/rehearsalReleased.test.ts
cp $EV/phaseB-release.test.ts.txt $S/wt-rel/tests/rehearsalRelease.test.ts
run() { (cd $S/$1 && REHEARSAL_PG=$PG/rehearsal_rel REHEARSAL_STATE=$S/rehearsal/state.json REHEARSAL_PHASE=$2 TZ=UTC npx vitest run tests/$3 > $S/rehearsal/phase-$2.log 2>&1); r=$?; echo "phase $2 ($1): exit $r $(grep -E 'Tests ' $S/rehearsal/phase-$2.log)"; [ $r = 0 ] || { grep -E "AssertionError|Error:|expected" $S/rehearsal/phase-$2.log | head -5; exit 1; }; }
run wt-main A rehearsalReleased.test.ts
pg_dump -s $PG/rehearsal_rel > $S/rehearsal/schema-released.sql
run wt-rel B0 rehearsalRelease.test.ts
run wt-rel B rehearsalRelease.test.ts
pg_dump -s $PG/rehearsal_rel > $S/rehearsal/schema-release.sql
run wt-main C rehearsalReleased.test.ts
run wt-rel D rehearsalRelease.test.ts
echo REHEARSAL_DONE
