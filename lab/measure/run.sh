#!/bin/bash
# The walk three times, each from a clean start, since what one run leaves (conversations, Tasks) lengthens the lists of the
# next: lab/measure/run.sh <repository> <name of the runs>
here=$(cd "$(dirname "$0")" && pwd); cd "$1" || exit 1
for turn in 1 2 3; do bash "$here/up.sh" "$1" > "/tmp/$2-up.log" 2>&1 && node "$here/day.mjs" "$here/runs/$2-$turn.json" > "/tmp/$2-$turn.log" 2>&1; grep -A1 -h FAILED "/tmp/$2-$turn.log"; done
