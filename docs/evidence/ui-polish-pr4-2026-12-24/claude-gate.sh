#!/bin/bash
# Scripted Claude for one gate: read the share, build the decision at the revision the overview reports, return it,
# and release the gate only once Stratovell has saved it. usage: claude-gate.sh <tag>
set -e
cd "$(dirname "$0")"
export PATH=/opt/node24/bin:$PATH ORIGIN=${ORIGIN:-http://pr4.localhost:3994} NO_PROXY='*' no_proxy='*'
tag=$1
node -r ./localhost-dns.cjs mcp.cjs read "$tag"
rev=$(python3 -I -c "import json,re,sys; r=json.load(open('claude/read-$tag.json')); print(re.findall(r'Stratovell share revision: (\d+)', ''.join(r['get_portfolio_overview']['texts']))[-1])")
python3 -I gen.py "$tag" "claude/decision-$tag.json" "$rev"
node -r ./localhost-dns.cjs mcp.cjs propose "claude/decision-$tag.json" "$tag" > "claude/propose-$tag.log"
python3 -I -c "import json; o=json.load(open('claude/propose-$tag.json')); print('isError', o['isError'], (o['texts'] or [''])[0][:160])"
python3 -I -c "import json,sys; sys.exit(1 if json.load(open('claude/propose-$tag.json'))['isError'] else 0)" && touch "claude/go-$tag"
