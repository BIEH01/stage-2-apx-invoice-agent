#!/usr/bin/env bash
# Runs the committed suite three times against a service that is NOT restarted
# between runs, and records enough to answer "what moved, and why".
#
# Note what this script deliberately does NOT do: it does not reset the database
# between runs. The suite's own global setup calls GET /createdb once per
# invocation, and that reset is part of the suite's design, so it is what the
# three runs should exercise. Resetting again from here would hide the very
# thing worth measuring — whether run N inherits anything from run N-1.
#
# For each run it saves the raw Playwright JSON, the harness-vs-findings
# classification, and the service's own view of its state afterwards, so any
# drift is visible rather than inferred.
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:9080}"
OUT="run-artifacts"
mkdir -p "$OUT"

echo "Checking the service is up at $BASE_URL ..."
curl -sf "$BASE_URL/" >/dev/null || {
  echo "Service not reachable. Start it first: (cd apx-invoice-api && docker compose up -d --wait)"
  exit 1
}

echo "Service uptime marker (container start time, to prove no restart):"
docker inspect -f '{{.State.StartedAt}}' apx-invoice-api 2>/dev/null || echo "  (docker inspect unavailable)"

for n in 1 2 3; do
  echo
  echo "===================== RUN $n ====================="
  set +e
  npx playwright test
  code=$?
  set -e

  cp test-results/results.json "$OUT/run-$n.json" 2>/dev/null || true
  npx tsx scripts/check-run.ts "$OUT/run-$n.json" > "$OUT/run-$n.summary.txt" 2>&1 || true
  head -1 "$OUT/run-$n.summary.txt"

  # What the service looks like once the run has finished: whether accounts or
  # invoices accumulated across runs is the concrete question here.
  {
    echo "# state after run $n"
    echo "## users"
    curl -s "$BASE_URL/users/v1"
    echo
    echo "## invoices"
    curl -s "$BASE_URL/invoices/v1"
    echo
  } > "$OUT/run-$n.state.txt"

  echo "Run $n exit code: $code (artifacts: $OUT/run-$n.{json,summary.txt,state.txt})"
done

echo
echo "Container start time again (identical to the first means no restart):"
docker inspect -f '{{.State.StartedAt}}' apx-invoice-api 2>/dev/null || true

echo
echo "All three runs complete. Diffing the summaries:"
diff "$OUT/run-1.summary.txt" "$OUT/run-2.summary.txt" >/dev/null 2>&1 \
  && echo "  run 1 vs 2: identical" || echo "  run 1 vs 2: DIFFERENT (investigate)"
diff "$OUT/run-2.summary.txt" "$OUT/run-3.summary.txt" >/dev/null 2>&1 \
  && echo "  run 2 vs 3: identical" || echo "  run 2 vs 3: DIFFERENT (investigate)"

# `tail -n +2` drops the "# state after run N" header this script writes, which
# differs by construction and would otherwise report drift that is not there.
diff <(tail -n +2 "$OUT/run-1.state.txt") <(tail -n +2 "$OUT/run-3.state.txt") >/dev/null 2>&1 \
  && echo "  service state after run 1 vs run 3: identical" \
  || echo "  service state after run 1 vs run 3: DIFFERENT (state is accumulating)"
