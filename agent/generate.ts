import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Groq from "groq-sdk";
import { loadCatalog } from "./openapi.ts";
import { renderSpecFile, writeContractSchemas } from "./render.ts";
import { GenerationOutput, Manifest, TestCase } from "./types.ts";
import { validateCases } from "./validate.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const SPEC_PATH = join(ROOT, "apx-invoice-api/openapi_specs/openapi3.yml");
/** Where the executable suite lands. Committed; this is what CI runs. */
const GENERATED_DIR = join(ROOT, "tests", "generated");
/**
 * Where the generator's bookkeeping lands: manifest.json, rejected.json and the
 * raw model response. Same place the offline renderer writes, so the two paths
 * report through one set of files rather than two that drift.
 */
const OUT_DIR = join(ROOT, "agent", "out");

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

const MODEL = process.env.GROQ_MODEL ?? "llama-3.3-70b-versatile";

/**
 * Completion cap per call. Generous on purpose: a contract tag needs a few
 * thousand tokens of JSON at most, and every model this has been pointed at
 * allows far more (gpt-oss-120b permits 65k, llama-3.3-70b 32k). It is set
 * explicitly rather than left to the provider default so that a truncated
 * response is a detectable error instead of silently invalid JSON.
 *
 * Override with GENERATE_MAX_TOKENS if a free-tier per-minute budget is
 * tighter than the model's own limit.
 */
const MAX_COMPLETION_TOKENS = Number(
  process.env.GENERATE_MAX_TOKENS ?? 8000,
);
const API_RETRIES = Number(process.env.GENERATE_API_RETRIES ?? 3);
const API_BACKOFF_MS = Number(process.env.GENERATE_BACKOFF_MS ?? 20_000);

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
async function askModel(
  messages: Array<{ role: "system" | "user"; content: string }>,
): Promise<{ cases: TestCase[]; raw: string }> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GROQ_API_KEY is not set. This step runs on your machine only; " +
        "copy .env.example to .env and add your key. CI does not need it.",
    );
  }

  const groq = new Groq({ apiKey });

  // Transient failures are retried with backoff. This is ordinary HTTP-client
  // hygiene, not a workaround for any one provider: an overloaded endpoint, a
  // throttled window or a truncated response are all worth one more attempt
  // before losing the run's work.
  let lastErr: unknown;
  for (let tryN = 1; tryN <= API_RETRIES; tryN++) {
    try {
      const completion = await groq.chat.completions.create({
        model: MODEL,
        temperature: 0,
        max_tokens: MAX_COMPLETION_TOKENS,
        response_format: { type: "json_object" },
        messages,
      });

      const choice = completion.choices[0];
      if (choice?.finish_reason === "length") {
        throw new Error(
          `response hit the ${MAX_COMPLETION_TOKENS}-token cap and its JSON is ` +
            "truncated; raise GENERATE_MAX_TOKENS or split the slice further",
        );
      }
      return {
        cases: safeParse(choice?.message?.content ?? "").cases ?? [],
        raw: choice?.message?.content ?? "",
      };
    } catch (err) {
      lastErr = err;
      if (tryN === API_RETRIES) break;
      const waitMs = API_BACKOFF_MS * tryN;
      console.log(
        `    request failed (${String(err).split("\n")[0].slice(0, 80)}); ` +
          `retrying in ${Math.round(waitMs / 1000)}s`,
      );
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw lastErr;
}

/** One attempt's outcome, kept for the manifest so the run is auditable. */
interface Attempt {
  /** Filled in by the caller once the tag loop knows which slice this was. */
  tag?: string;
  attempt: number;
  proposed: number;
  accepted: number;
  rejected: number;
  rejectionReasons: string[];
}

const MAX_ATTEMPTS = 2;

/**
 * Ask for cases, validate, and give the model exactly one chance to fix what
 * the validator threw out.
 *
 * The retry is not a second blind roll: it feeds back the specific rejected
 * cases and the specific reason each one failed, and asks for replacements for
 * those alone. Cases that already passed are kept as they are — re-rolling them
 * would trade a known-good set for a fresh chance to hallucinate.
 *
 * Anything still invalid after the retry is dropped, not repaired. Repairing
 * means guessing what the model meant, which puts back the unreliability the
 * validator exists to remove. A dropped case is visible in rejected.json and
 * counted in the manifest; a silently rewritten one is neither.
 */
async function generateCases(
  tag: string,
  catalogJson: string,
  catalogMeta: { title: string; version: string },
  catalog: Parameters<typeof validateCases>[1],
): Promise<{
  accepted: TestCase[];
  rejected: ReturnType<typeof validateCases>["rejected"];
  attempts: Attempt[];
  rawResponses: string[];
}> {
  const system = loadPrompt("system.txt");
  const user = loadPrompt("user.txt")
    .replace("{{TITLE}}", catalogMeta.title)
    .replace("{{VERSION}}", catalogMeta.version)
    .replace("{{TAG}}", tag)
    .replace("{{CATALOG_JSON}}", catalogJson);

  const messages: Array<{ role: "system" | "user"; content: string }> = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];

  const accepted: TestCase[] = [];
  const attempts: Attempt[] = [];
  const rawResponses: string[] = [];
  let rejected: ReturnType<typeof validateCases>["rejected"] = [];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const { cases, raw } = await askModel(messages);
    rawResponses.push(raw);

    // Validate against what we already accepted, so the retry cannot
    // reintroduce a duplicate id.
    const result = validateCases([...accepted, ...cases], catalog);
    const newlyAccepted = result.accepted.slice(accepted.length);
    accepted.length = 0;
    accepted.push(...result.accepted);
    rejected = result.rejected;

    attempts.push({
      attempt,
      proposed: cases.length,
      accepted: newlyAccepted.length,
      rejected: rejected.length,
      rejectionReasons: rejected.flatMap((r) => r.reasons),
    });

    console.log(
      `  attempt ${attempt}: proposed ${cases.length}, ` +
        `accepted ${newlyAccepted.length}, rejected ${rejected.length}`,
    );
    for (const r of rejected) {
      console.log(`    - ${r.case.id ?? "(no id)"}: ${r.reasons.join("; ")}`);
    }

    if (rejected.length === 0 || attempt === MAX_ATTEMPTS) break;

    messages.push({
      role: "user",
      content:
        "Your previous response contained cases that failed validation " +
        "against the contract. Each one below is followed by why it was " +
        "rejected. Return a JSON object { \"cases\": [ ... ] } containing " +
        "ONLY corrected replacements for these — do not resend the cases " +
        "that were accepted, and do not repeat a rejected case unchanged. " +
        "If a case cannot be corrected without breaking a rule, omit it " +
        "entirely rather than guessing.\n\n" +
        rejected
          .map(
            (r) =>
              `- ${r.case.id ?? "(no id)"} (${r.case.method} ${r.case.path}): ` +
              r.reasons.join("; "),
          )
          .join("\n"),
    });
  }

  return { accepted, rejected, attempts, rawResponses };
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

  // One call per contract tag rather than one for the whole contract.
  //
  // Primarily a design choice: a focused slice gets a focused prompt, the
  // retry can re-ask about one tag instead of re-rolling everything, and a tag
  // that fails costs only that tag. Asking for all 14 operations at once also
  // produced responses large enough to truncate, which cost the whole run —
  // corroboration, not the reason.
  const tags = [...new Set(catalog.operations.map((o) => o.tag))];
  console.log(`Generating per tag: ${tags.join(", ")}\n`);

  const accepted: TestCase[] = [];
  const rejected: ReturnType<typeof validateCases>["rejected"] = [];
  const attempts: Attempt[] = [];
  const stamp = Date.now();

  const failedTags: Array<{ tag: string; error: string }> = [];

  for (const tag of tags) {
    console.log(`[${tag}]`);
    const slice = catalogForModel.filter((o) => o.tag === tag);
    try {
      const result = await generateCases(
        tag,
        JSON.stringify(slice, null, 2),
        { title: catalog.title, version: catalog.version },
        catalog,
      );

      accepted.push(...result.accepted);
      rejected.push(...result.rejected);
      attempts.push(...result.attempts.map((a) => ({ ...a, tag })));
      result.rawResponses.forEach((raw, i) =>
        writeFileSync(
          join(OUT_DIR, `raw-response.${stamp}.${tag}.attempt-${i + 1}.json`),
          raw,
          "utf8",
        ),
      );
    } catch (err) {
      // One tag failing is not a reason to throw away the tags that worked.
      // It is recorded, reported and reflected in the coverage numbers, so a
      // partial generation is visibly partial rather than quietly short.
      const message = String(err).split("\n")[0];
      console.error(`  [${tag}] FAILED: ${message}`);
      failedTags.push({ tag, error: message });
    }
  }

  // Each tag was validated on its own, so ids are unique within a tag but not
  // necessarily across them. One final pass over the merged set catches a
  // collision that neither call could have seen.
  const merged = validateCases(accepted, catalog);
  accepted.length = 0;
  accepted.push(...merged.accepted);
  rejected.push(...merged.rejected);

  console.log(
    `\nAccepted ${accepted.length}, ` +
      `${rejected.length} rejected (dropped, not repaired).`,
  );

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

  const schemaCount = writeContractSchemas(catalog, GENERATED_DIR);
  console.log(`Wrote contract-schemas.json (${schemaCount} response schemas)`);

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
    casesProposed: attempts.reduce((n, a) => n + a.proposed, 0),
    casesAccepted: accepted.length,
    casesRejected: rejected.length,
    attempts,
    failedTags,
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
