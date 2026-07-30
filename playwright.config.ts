import { defineConfig } from "@playwright/test";

/**
 * The service under test is single-process (Flask dev server, per its README),
 * so there is nothing to gain from parallelism and plenty to lose: parallel
 * workers would race on the shared database. We pin workers to 1.
 *
 * retries is deliberately 0. Retrying would paper over exactly the run-to-run
 * instability the assignment asks us to observe and explain. If a test is
 * flaky we want the first failure recorded, not silently retried away.
 */
const BASE_URL = process.env.BASE_URL ?? "http://localhost:9080";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "playwright-report" }],
    ["json", { outputFile: "test-results/results.json" }],
  ],
  // Reset the database to its seeded state exactly once before the suite runs,
  // so every `playwright test` invocation starts from the same known point.
  // This is how we make the three required runs comparable.
  globalSetup: "./tests/helpers/global-setup.ts",
  use: {
    baseURL: BASE_URL,
    extraHTTPHeaders: {
      "Content-Type": "application/json",
    },
    trace: "off",
  },
  // Two projects. `contract` is the LLM-generated coverage of documented
  // behaviour and gates CI. `security` is the hand-written confidentiality
  // property; CI runs it but does not let it fail the build (see REPORT.md).
  // Running with no --project flag runs both, which is what you want locally.
  projects: [
    { name: "contract", testMatch: /generated\/.*\.spec\.ts/ },
    { name: "security", testMatch: /security\/.*\.spec\.ts/ },
  ],
  timeout: 30_000,
  expect: { timeout: 10_000 },
});
