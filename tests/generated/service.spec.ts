// GENERATED FILE — do not edit by hand.
// Live LLM output from llama-3.3-70b-versatile, validated against the contract.
// Group: service. Cases: 1.
// Regenerate with: npm run generate  (live LLM)  or  npm run generate:offline
import { test, expect } from '@playwright/test';
import { authHeader } from '../helpers/client.ts';
import { expectContractShape } from '../helpers/contract.ts';

test.describe("contract: service", () => {

  test("get-service-banner-200 — service banner is returned", async ({ request }) => {
    const res = await request.get("/", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(200);
    await expectContractShape(res, "api_views.main.basic", 200);
  });
});
