import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Groq from "groq-sdk";
import { loadCatalog } from "./openapi.ts";
import { renderSpecFile } from "./render.ts";
import { GenerationOutput, Manifest, TestCase } from "./types.ts";
import { validateCases } from "./validate.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const SPEC_PATH = join(ROOT, "apx-invoice-api/openapi_specs/openapi3.yml");
const OUT_DIR = join(ROOT, "tests", "generated");
const GENERATED_DIR = OUT_DIR;

const ENV_PATH = join(ROOT, ".env");
if (existsSync(ENV_PATH)) {
  for (const line of readFileSync(ENV_PATH, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex === -1) continue;
    const key = trimmed.slice(0, separatorIndex).trim();
    const value = trimmed.slice(separatorIndex + 1).trim();
    if (!process.env[key]) process.env[key] = value;
  }
}

const MODEL = process.env.GROQ_MODEL ?? "openai/gpt-oss-120b";

function loadPrompt(name: string): string {
  return readFileSync(join(__dirname, "prompts", name), "utf8");
}

/**
 * Ask the model for cases. We constrain it three ways at once:
 *  - JSON response format (the API refuses to return anything else),
 *  - temperature 0 for the most reproducible output the provider will give,
 *  - a system prompt that forbids inventing endpoints or status codes.
 * Constraint is necessary but not sufficient — validate.ts is the real gate.
 */
async function requestCases(catalogJson: string, catalogMeta: {
  title: string;
  version: string;
}): Promise<{ cases: TestCase[]; raw: string }> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GROQ_API_KEY is not set. This step runs on your machine only; " +
        "copy .env.example to .env and add your key. CI does not need it.",
    );
  }

  const groq = new Groq({ apiKey });
  const system = loadPrompt("system.txt");
  const user = loadPrompt("user.txt")
    .replace("{{TITLE}}", catalogMeta.title)
    .replace("{{VERSION}}", catalogMeta.version)
    .replace("{{CATALOG_JSON}}", catalogJson);

  const completion = await groq.chat.completions.create({
    model: MODEL,
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  });

  const raw = completion.choices[0]?.message?.content ?? "";
  const parsed = safeParse(raw);
  return { cases: parsed.cases ?? [], raw };
}

/** Defensive parse: strip any stray code fences before JSON.parse. */
function safeParse(raw: string): GenerationOutput {
  const cleaned = raw.replace(/```json/gi, "").replace(/```/g, "").trim();
  try {
    return JSON.parse(cleaned) as GenerationOutput;
  } catch (err) {
    throw new Error(
      `Model did not return parseable JSON. First 300 chars:\n${cleaned.slice(
        0,
        300,
      )}\n(${String(err)})`,
    );
  }
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  mkdirSync(GENERATED_DIR, { recursive: true });

  const catalog = loadCatalog(SPEC_PATH);
  const catalogForModel = catalog.operations.map((o) => ({
    operationId: o.operationId,
    method: o.method,
    path: o.path,
    tag: o.tag,
    summary: o.summary,
    requiresAuth: o.requiresAuth,
    documentedStatuses: o.documentedStatuses,
    pathParams: o.pathParams,
    requestBodyProps: o.requestBodyProps,
  }));

  console.log(
    `Contract: ${catalog.title} v${catalog.version} — ${catalog.operations.length} operations`,
  );
  console.log(`Model: ${MODEL}`);

  const { cases, raw } = await requestCases(
    JSON.stringify(catalogForModel, null, 2),
    { title: catalog.title, version: catalog.version },
  );
  writeFileSync(
    join(OUT_DIR, `raw-response.${Date.now()}.json`),
    raw,
    "utf8",
  );
  console.log(`Model proposed ${cases.length} cases`);

  const { accepted, rejected } = validateCases(cases, catalog);
  console.log(`Accepted ${accepted.length}, rejected ${rejected.length}`);
  if (rejected.length > 0) {
    console.log("\nRejected cases (dropped, not repaired):");
    for (const r of rejected) {
      console.log(`  - ${r.case.id ?? "(no id)"}: ${r.reasons.join("; ")}`);
    }
  }

  // Group accepted cases by their `group` field and render one spec per group.
  const groups = new Map<string, TestCase[]>();
  for (const c of accepted) {
    const g = c.group || "misc";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(c);
  }

  const provenance = `Live LLM output from ${MODEL}, validated against the contract.`;
  for (const [group, groupCases] of groups) {
    const file = join(GENERATED_DIR, `${group}.spec.ts`);
    writeFileSync(file, renderSpecFile(group, groupCases, provenance), "utf8");
    console.log(`Wrote ${file} (${groupCases.length} cases)`);
  }

  // Coverage bookkeeping for the manifest.
  const coveredOps = new Set(accepted.map((c) => c.operationId));
  const allOps = catalog.operations.map((o) => o.operationId);
  const uncovered = allOps.filter((id) => !coveredOps.has(id));

  const manifest: Manifest = {
    generatedAt: new Date().toISOString(),
    model: MODEL,
    specTitle: catalog.title,
    specVersion: catalog.version,
    operationsInContract: catalog.operations.length,
    casesProposed: cases.length,
    casesAccepted: accepted.length,
    casesRejected: rejected.length,
    operationsCovered: [...coveredOps].sort(),
    operationsUncovered: uncovered.sort(),
  };
  writeFileSync(
    join(OUT_DIR, "manifest.json"),
    JSON.stringify(manifest, null, 2),
    "utf8",
  );
  writeFileSync(
    join(OUT_DIR, "rejected.json"),
    JSON.stringify(rejected, null, 2),
    "utf8",
  );

  if (uncovered.length > 0) {
    console.log(
      `\nUncovered operations (no accepted case): ${uncovered.join(", ")}`,
    );
  }
  console.log("\nGeneration complete. Review tests/generated/ before committing.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
