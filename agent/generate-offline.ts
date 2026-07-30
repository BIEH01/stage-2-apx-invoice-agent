import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCatalog } from "./openapi.ts";
import { renderSpecFile, writeContractSchemas } from "./render.ts";
import { TestCase } from "./types.ts";
import { validateCases } from "./validate.ts";

/**
 * Renders the committed suite from agent/fixtures/cases.seed.json WITHOUT
 * calling any LLM. This exists so a clean clone is CI-green before you run the
 * real generator, and so the render+validate pipeline can be exercised offline.
 * It uses the SAME renderer and validator as the live path; only the source of
 * the cases differs. The file header it writes says so plainly.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const SPEC_PATH = join(ROOT, "apx-invoice-api/openapi_specs/openapi3.yml");
const GENERATED_DIR = join(ROOT, "tests/generated");
const OUT_DIR = join(ROOT, "agent/out");
const SEED = join(__dirname, "fixtures/cases.seed.json");

const PROVENANCE =
  "Rendered OFFLINE from agent/fixtures/cases.seed.json — NOT live LLM output. " +
  "Run `npm run generate` with a Groq key to replace with the model's output.";

function main() {
  mkdirSync(GENERATED_DIR, { recursive: true });
  mkdirSync(OUT_DIR, { recursive: true });

  const catalog = loadCatalog(SPEC_PATH);
  const seed = JSON.parse(readFileSync(SEED, "utf8")) as { cases: TestCase[] };

  const { accepted, rejected } = validateCases(seed.cases, catalog);
  console.log(
    `Seed cases: ${seed.cases.length}, accepted ${accepted.length}, rejected ${rejected.length}`,
  );
  for (const r of rejected) {
    console.log(`  rejected ${r.case.id}: ${r.reasons.join("; ")}`);
  }

  const groups = new Map<string, TestCase[]>();
  for (const c of accepted) {
    const g = c.group || "misc";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(c);
  }

  for (const [group, cs] of groups) {
    const file = join(GENERATED_DIR, `${group}.spec.ts`);
    writeFileSync(file, renderSpecFile(group, cs, PROVENANCE), "utf8");
    console.log(`Wrote ${file} (${cs.length} cases)`);
  }

  const schemaCountOffline = writeContractSchemas(catalog, GENERATED_DIR);
  console.log(`Wrote contract-schemas.json (${schemaCountOffline} response schemas)`);

  const coveredOps = new Set(accepted.map((c) => c.operationId));
  const allOps = catalog.operations.map((o) => o.operationId);
  const uncovered = allOps.filter((id) => !coveredOps.has(id));
  writeFileSync(
    join(OUT_DIR, "manifest.json"),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        model: "OFFLINE-SEED (not an LLM)",
        source: "agent/fixtures/cases.seed.json",
        specTitle: catalog.title,
        specVersion: catalog.version,
        operationsInContract: catalog.operations.length,
        casesProposed: seed.cases.length,
        casesAccepted: accepted.length,
        casesRejected: rejected.length,
        operationsCovered: [...coveredOps].sort(),
        operationsUncovered: uncovered.sort(),
      },
      null,
      2,
    ),
    "utf8",
  );
  if (uncovered.length > 0) console.log(`Uncovered operations: ${uncovered.join(", ")}`);
  console.log("Offline render complete.");
}

main();
