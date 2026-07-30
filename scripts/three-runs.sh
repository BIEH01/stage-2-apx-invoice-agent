#!/usr/bin/env bash
# Runs the committed suite three times against a service that is NOT restarted
# between runs. Reseeds the DB before each run (global setup does this too, but
# we make it explicit here) and saves each run's JSON result for the report.
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:9080}"
OUT="run-artifacts"
mkdir -p "$OUT"

echo "Checking the service is up at $BASE_URL ..."
curl -sf "$BASE_URL/" >/dev/null || {
  echo "Service not reachable. Start it first: (cd apx-invoice-api && docker compose up -d --wait)"
  exit 1
}

for n in 1 2 3; do
  echo
  echo "===================== RUN $n ====================="
  # global-setup reseeds, but reseed here too so intent is obvious.
  curl -s "$BASE_URL/createdb" >/dev/null
  set +e
  npx playwright test
  code=$?
  set -e
  cp test-results/results.json "$OUT/run-$n.json" 2>/dev/null || true
  echo "Run $n exit code: $code (saved $OUT/run-$n.json)"
done

echo
echo "All three runs complete. JSON results in $OUT/. Summarise them in REPORT.md."
