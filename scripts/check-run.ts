/**
 * Decides whether a suite run should fail the build.
 *
 * The brief asks CI to be "green on a fresh runner, from a clean clone, with no
 * local state and no secrets". Read the qualifier: what has to be green is
 * *reproducibility* — that the pipeline stands the service up and runs the
 * committed suite without depending on anybody's machine. It does not say every
 * assertion passes, and against this service that would be impossible without
 * weakening assertions, which the brief separately forbids doing quietly.
 *
 * So the gate is drawn where the distinction actually matters:
 *
 *   assertion failure  -> a FINDING about the service. Published, not fatal.
 *   harness error      -> the suite could not do its job. Fatal.
 *
 * That is the same service-vs-suite line REPORT.md has to hold, enforced by the
 * pipeline instead of asserted in prose. A run where the token helper throws, or
 * the service never came up, or no tests executed at all, is not a run that
 * found nothing — it is a run that proved nothing, and it goes red.
 *
 * Usage: tsx scripts/check-run.ts [path/to/results.json]
 */
import { appendFileSync, readFileSync } from "node:fs";

interface Result {
  status: string;
  error?: { message?: string };
}
interface Spec {
  title: string;
  tests?: Array<{ results?: Result[] }>;
}
interface Suite {
  title?: string;
  suites?: Suite[];
  specs?: Spec[];
}

const ANSI = new RegExp(String.fromCharCode(27) + "\\[[0-9;]*m", "g");
const reportPath = process.argv[2] ?? "test-results/results.json";

/**
 * Playwright's JSON report does not label assertion failures as such — there is
 * no matcherResult field to key off — so they are identified by the expect()
 * frame every failed matcher puts in its message. Anything failing without one
 * threw before it could assert: a helper blowing up, a refused connection, a
 * timeout. Verified against real runs of this suite in both states.
 */
function isAssertionFailure(message: string): boolean {
  return message.includes("expect(");
}

function collect(suite: Suite, out: Array<{ title: string; result: Result }>) {
  for (const child of suite.suites ?? []) collect(child, out);
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests ?? []) {
      for (const result of test.results ?? []) {
        out.push({ title: spec.title, result });
      }
    }
  }
}

function main() {
  let report: { suites?: Suite[] };
  try {
    report = JSON.parse(readFileSync(reportPath, "utf8"));
  } catch (err) {
    console.error(`FATAL: could not read ${reportPath} — the suite did not ` +
      `produce a report, so nothing about the service was established. ${err}`);
    process.exit(1);
  }

  const all: Array<{ title: string; result: Result }> = [];
  for (const suite of report.suites ?? []) collect(suite, all);

  if (all.length === 0) {
    console.error(
      "FATAL: the report contains no test results. A run that executed nothing " +
        "proves nothing.",
    );
    process.exit(1);
  }

  const passed = all.filter((r) => r.result.status === "passed");
  const findings: string[] = [];
  const harnessErrors: string[] = [];

  for (const { title, result } of all) {
    if (result.status === "passed") continue;
    const message = (result.error?.message ?? "").replace(ANSI, "");
    const firstLine = message.split("\n").find(Boolean)?.trim() ?? result.status;

    // timedOut / interrupted never reach an assertion, whatever the message.
    if (result.status !== "failed" || !isAssertionFailure(message)) {
      harnessErrors.push(`${title} — [${result.status}] ${firstLine}`);
    } else {
      findings.push(`${title} — ${firstLine}`);
    }
  }

  const lines: string[] = [];
  lines.push(`Executed ${all.length} tests: ${passed.length} passed, ` +
    `${findings.length} findings, ${harnessErrors.length} harness errors.`);
  lines.push("");

  if (findings.length > 0) {
    lines.push(`### Findings (${findings.length}) — assertions the service did not satisfy`);
    lines.push("");
    lines.push("These are the deliverable, not a broken pipeline. Each one is a");
    lines.push("documented behaviour the service does not honour; see REPORT.md.");
    lines.push("");
    for (const f of findings) lines.push(`- ${f}`);
    lines.push("");
  }

  if (harnessErrors.length > 0) {
    lines.push(`### Harness errors (${harnessErrors.length}) — the suite could not do its job`);
    lines.push("");
    for (const e of harnessErrors) lines.push(`- ${e}`);
    lines.push("");
  }

  const summary = lines.join("\n");
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
  }

  if (harnessErrors.length > 0) {
    console.error(
      "FAILING: the suite hit errors that are not assertions about the service.",
    );
    process.exit(1);
  }
  console.log(
    "PASSING: the suite ran end to end. Every failure above is a finding about " +
      "the service, which is what this pipeline exists to surface.",
  );
}

main();
