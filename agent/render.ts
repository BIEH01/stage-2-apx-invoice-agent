import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Catalog } from "./openapi.ts";
import { TestCase } from "./types.ts";

/**
 * Writes the contract's response schemas next to the generated specs, keyed by
 * `operationId:status`, for tests/helpers/contract.ts to check bodies against.
 *
 * Extracted mechanically from openapi3.yml — no model involvement — so it is
 * regenerated on every run of either generator and always matches the contract
 * the suite was built from.
 */
export function writeContractSchemas(
  catalog: Catalog,
  generatedDir: string,
): number {
  const schemas: Record<string, unknown> = {};
  for (const op of catalog.operations) {
    for (const [status, schema] of Object.entries(op.responseSchemas)) {
      schemas[`${op.operationId}:${status}`] = schema;
    }
  }
  writeFileSync(
    join(generatedDir, "contract-schemas.json"),
    JSON.stringify(schemas, null, 2),
    "utf8",
  );
  return Object.keys(schemas).length;
}

/**
 * Deterministic renderer: validated cases -> a Playwright spec file.
 *
 * The model never emits any of the strings below. The request plumbing, the
 * auth-header injection, the status assertion and the body-key assertion are
 * all fixed code that we own. The only thing that varies per case is data that
 * has already passed validation. Both the live generator (generate.ts) and the
 * offline seed renderer (generate-offline.ts) call this one function, so the
 * two paths cannot drift.
 */

function tsLiteral(value: unknown): string {
  return JSON.stringify(value ?? null);
}

function fillPath(path: string, params?: Record<string, string>): string {
  if (!params) return path;
  return path.replace(/\{(\w+)\}/g, (_, name) =>
    encodeURIComponent(params[name] ?? `{${name}}`),
  );
}

function renderCase(c: TestCase): string {
  const url = fillPath(c.path, c.pathParams);
  const method = c.method.toLowerCase();
  const hasBody = c.body !== undefined && c.body !== null;

  // `await`: authHeader logs in lazily inside the worker process. See the
  // comment on authHeader in tests/helpers/client.ts for why it cannot be
  // synchronous.
  const requestOpts: string[] = [
    `headers: await authHeader(${tsLiteral(c.auth)})`,
  ];
  if (hasBody) requestOpts.push(`data: ${tsLiteral(c.body)}`);

  const bodyAssertions = (c.assertBodyContains ?? [])
    .map(
      (key) =>
        `    expect(body, 'expected key "${key}" in response body').toHaveProperty(${tsLiteral(
          key,
        )});`,
    )
    .join("\n");

  // Every case gets the contract-shape check, whether or not the model chose
  // to assert anything about the body. The model decides which requests are
  // worth making; what a response must look like is not its call — the
  // contract already says.
  const contractCheck =
    `    await expectContractShape(res, ${tsLiteral(c.operationId)}, ${c.expectedStatus});`;

  return `  test(${tsLiteral(`${c.id} — ${c.description}`)}, async ({ request }) => {
    const res = await request.${method}(${tsLiteral(url)}, { ${requestOpts.join(", ")} });
    expect(res.status(), 'status code').toBe(${c.expectedStatus});
${contractCheck}
${bodyAssertions ? `    const body = await res.json().catch(() => ({}));\n${bodyAssertions}\n` : ""}  });`;
}

/**
 * @param provenance a short line describing where the cases came from; it is
 *   written into the file header so a reader always knows whether a committed
 *   spec is live LLM output or the offline seed.
 */
export function renderSpecFile(
  group: string,
  cases: TestCase[],
  provenance: string,
): string {
  const header = `// GENERATED FILE — do not edit by hand.
// ${provenance}
// Group: ${group}. Cases: ${cases.length}.
// Regenerate with: npm run generate  (live LLM)  or  npm run generate:offline
import { test, expect } from '@playwright/test';
import { authHeader } from '../helpers/client.ts';
import { expectContractShape } from '../helpers/contract.ts';

test.describe(${JSON.stringify(`contract: ${group}`)}, () => {
`;
  const body = cases.map(renderCase).join("\n\n");
  return `${header}\n${body}\n});\n`;
}
