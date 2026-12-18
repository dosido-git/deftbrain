#!/bin/sh
# Usage: sh batch_export.sh 2026-12-18 extra-weekly-*.jsonl   -> outreach/new-prospects-batch-<date>.csv
# Exports in this folder first: export.py skips addresses already in outreach/new-prospects-*.csv.
cd "$(dirname "$0")" || exit 1
D=$1; shift
FINAL=../new-prospects-batch-$D.csv
[ -e "$FINAL" ] && { echo "$FINAL exists; not overwriting"; exit 1; }
mv verdicts.json verdicts.hold; python3 export.py batch-weekly.csv "$@" >/dev/null; mv verdicts.hold verdicts.json
node judge.mjs batch-weekly.csv verdicts.json && node mxcheck.mjs batch-weekly.csv mx.json && python3 export.py batch-weekly.csv "$@" && mv batch-weekly.csv "$FINAL"
