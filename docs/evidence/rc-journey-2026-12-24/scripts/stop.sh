#!/bin/bash
# usage: stop.sh <int|main>   stops only the next-server whose working directory is that worktree.
S=/tmp/claude-0/-home-user-atlas-proposal-engine/e624e16a-b99c-5976-b0eb-e82db954cc07/scratchpad
for p in $(pgrep -f next-server); do [ "$(readlink /proc/$p/cwd)" = "$S/wt-$1" ] && kill $p && echo "stopped $p"; done
