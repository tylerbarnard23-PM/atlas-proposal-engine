#!/bin/bash
# Answer each scripted-Claude gate as the journey reaches it.
cd "$(dirname "$0")"
for tag in "$@"; do
  while [ ! -f "claude/waiting-$tag.json" ]; do sleep 1; done
  bash claude-gate.sh "$tag" > "claude/gate-$tag.log" 2>&1
done
