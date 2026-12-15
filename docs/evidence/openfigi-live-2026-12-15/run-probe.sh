#!/bin/bash
# Runs the live OpenFIGI probe once from the release worktree; writes probe-results.json beside this script.
D=$(cd "$(dirname "$0")" && pwd); WT=$(cd "$D/../../.." && pwd)
export PATH=/opt/node24/bin:$PATH
cp "$D/probe.test.ts.txt" "$WT/tests/openFigiLiveProbe.test.ts"
(cd "$WT" && OPENFIGI_PROBE=1 OPENFIGI_PROBE_OUT="$D/probe-results.json" TZ=UTC npx vitest run tests/openFigiLiveProbe.test.ts); r=$?
unlink "$WT/tests/openFigiLiveProbe.test.ts"
exit $r
