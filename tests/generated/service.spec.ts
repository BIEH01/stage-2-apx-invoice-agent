// GENERATED FILE — do not edit by hand.
// Rendered OFFLINE from agent/fixtures/cases.seed.json — NOT live LLM output. Run `npm run generate` with a Groq key to replace with the model's output.
// Group: service. Cases: 2.
// Regenerate with: npm run generate  (live LLM)  or  npm run generate:offline
import { test, expect } from '@playwright/test';
import { authHeader } from '../helpers/client.ts';

test.describe("contract: service", () => {

  test("service-banner-200 — service banner returns name and version", async ({ request }) => {
    const res = await request.get("/", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(200);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
    expect(body, 'expected key "version" in response body').toHaveProperty("version");
  });

  test("createdb-200 — reset endpoint reseeds and returns 200", async ({ request }) => {
    const res = await request.get("/createdb", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(200);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
  });
});
