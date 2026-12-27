#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export CAPTURE=${CAPTURE:-preview}
mkdir -p "$CAPTURE"
node cli.mjs
node cli.mjs --json > "$CAPTURE/fiji.json"
node cli.mjs --verify "$CAPTURE/fiji.json"
node tests/check.mjs "$CAPTURE/performance.json"
if [ "${FULL:-0}" = 1 ]; then
  "${PYTHON:-python3}" -B tests/reference.py > "$CAPTURE/reference.json"
  cat "$CAPTURE/reference.json"
  "${PYTHON:-python3}" -B tests/compare.py "$CAPTURE/timing.json" > "$CAPTURE/results.json"
  cmp results.json "$CAPTURE/results.json"
  echo 'Baseline results and counterexamples match.'
fi
if [ "${BROWSER_TESTS:-0}" = 1 ]; then node tests/browser.cjs; fi
