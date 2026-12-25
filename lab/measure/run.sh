#!/bin/bash
# The walk three times, each on the demo's own data put back first: lab/measure/run.sh <repository> <name of the runs>
here=$(cd "$(dirname "$0")" && pwd); cd "$1" || exit 1
for turn in 1 2 3; do npm run -s demo:seed > /dev/null && node "$here/day.mjs" "$here/runs/$2-$turn.json" > "/tmp/$2-$turn.log" 2>&1; grep -A1 -h FAILED "/tmp/$2-$turn.log"; done
