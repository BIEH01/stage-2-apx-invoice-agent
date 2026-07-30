import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type APIResponse } from "@playwright/test";
import Ajv, { type ValidateFunction } from "ajv";

/**
 * Asserts that a response body matches the shape the contract documents for
 * that operation and status.
 *
 * Why this exists: the generated cases assert status codes and, when the model
 * thinks of it, the presence of a few keys. Across a full generation run only
 * 4 of 65 proposed cases asserted anything about the body at all — so the suite
 * passed while the service returned `amount` as a string, omitted a field the
 * contract marks required, and answered 401 in a completely different envelope
 * than the documented one. None of that is the model's fault: deciding what a
 * response must look like is not a judgement call, it is written down in the
 * contract, and reading it is the harness's job.
 *
 * Schemas come from `contract-schemas.json`, which the generator extracts
 * straight from openapi3.yml with $refs resolved. No LLM is involved in
 * producing them.
 *
 * Deliberately permissive about extra properties: a response carrying a field
 * the contract does not mention is not by itself a violation. Strict about the
 * two things the contract does state — `required` properties must be present,
 * and declared types and enums must hold.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));

type SchemaMap = Record<string, unknown>;

let schemas: SchemaMap | null = null;
const compiled = new Map<string, ValidateFunction>();

// `strict: false` because OpenAPI 3.0 schemas carry keywords JSON Schema does
// not know (`example`, `nullable`); they are annotations here, not assertions.
const ajv = new Ajv({ strict: false, allErrors: true });

function loadSchemas(): SchemaMap {
  if (schemas) return schemas;
  const path = join(__dirname, "..", "generated", "contract-schemas.json");
  try {
    schemas = JSON.parse(readFileSync(path, "utf8")) as SchemaMap;
  } catch (err) {
    throw new Error(
      `could not read ${path} — regenerate the suite (npm run generate, or ` +
        `npm run generate:offline). ${String(err)}`,
    );
  }
  return schemas;
}

/**
 * @param operationId the contract operationId, e.g. api_views.invoices.get_by_ref
 * @param status the status code actually asserted by the calling test
 */
export async function expectContractShape(
  res: APIResponse,
  operationId: string,
  status: number,
): Promise<void> {
  const key = `${operationId}:${status}`;
  const schema = loadSchemas()[key];

  // No documented JSON body for this status (a bare 204, or `content: {}`).
  // Nothing to check, and nothing wrong with that.
  if (!schema) return;

  let validate = compiled.get(key);
  if (!validate) {
    validate = ajv.compile(schema as object);
    compiled.set(key, validate);
  }

  const text = await res.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    expect(
      text,
      `${operationId} ${status}: contract documents a JSON body, got something unparseable`,
    ).toBe("<valid JSON>");
    return;
  }

  if (!validate(body)) {
    const problems = (validate.errors ?? [])
      .map((e) => `  ${e.instancePath || "(root)"} ${e.message}`)
      .join("\n");
    expect(
      `${JSON.stringify(body)}\n${problems}`,
      `response does not match the contract's schema for ${operationId} ${status}`,
    ).toBe("<a body matching the contract>");
  }
}
