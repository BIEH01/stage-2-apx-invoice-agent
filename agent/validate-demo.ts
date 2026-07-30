import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCatalog } from "./openapi.ts";
import { TestCase } from "./types.ts";
import { validateCases } from "./validate.ts";

/**
 * Shows the validation guard doing its job on cases an LLM might realistically
 * hallucinate. Run: npm run validate:demo
 */
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const catalog = loadCatalog(
  join(ROOT, "apx-invoice-api/openapi_specs/openapi3.yml"),
);
const seed = JSON.parse(
  readFileSync(join(__dirname, "fixtures/cases.hallucinated.json"), "utf8"),
) as { cases: TestCase[] };

const { accepted, rejected } = validateCases(seed.cases, catalog);

console.log(`\nFed ${seed.cases.length} cases through the validator.\n`);
console.log(`ACCEPTED (${accepted.length}):`);
for (const c of accepted) console.log(`  ✓ ${c.id}`);
console.log(`\nREJECTED (${rejected.length}) — dropped, not repaired:`);
for (const r of rejected) {
  console.log(`  ✗ ${r.case.id}`);
  for (const reason of r.reasons) console.log(`      - ${reason}`);
}
console.log();
