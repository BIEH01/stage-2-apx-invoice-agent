import { TestCase } from "./types.ts";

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

  return `  test(${tsLiteral(`${c.id} — ${c.description}`)}, async ({ request }) => {
    const res = await request.${method}(${tsLiteral(url)}, { ${requestOpts.join(", ")} });
    expect(res.status(), 'status code').toBe(${c.expectedStatus});
${bodyAssertions ? `    const body = await res.json().catch(() => ({}));\n${bodyAssertions}` : ""}
  });`;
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

test.describe(${JSON.stringify(`contract: ${group}`)}, () => {
`;
  const body = cases.map(renderCase).join("\n\n");
  return `${header}\n${body}\n});\n`;
}
