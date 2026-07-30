// GENERATED FILE — do not edit by hand.
// Rendered OFFLINE from agent/fixtures/cases.seed.json — NOT live LLM output. Run `npm run generate` with a Groq key to replace with the model's output.
// Group: invoices. Cases: 7.
// Regenerate with: npm run generate  (live LLM)  or  npm run generate:offline
import { test, expect } from '@playwright/test';
import { authHeader } from '../helpers/client.ts';

test.describe("contract: invoices", () => {

  test("list-invoices-200 — lists invoice references and owners", async ({ request }) => {
    const res = await request.get("/invoices/v1", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(200);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "invoices" in response body').toHaveProperty("invoices");
  });

  test("create-invoice-200 — authenticated account raises a new invoice", async ({ request }) => {
    const res = await request.post("/invoices/v1", { headers: await authHeader("acme"), data: {"invoice_ref":"INV-3001","amount":2400,"internal_note":"Seeded by generated suite."} });
    expect(res.status(), 'status code').toBe(200);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
  });

  test("create-invoice-duplicate-ref-400 — a reference already used by this account is rejected", async ({ request }) => {
    const res = await request.post("/invoices/v1", { headers: await authHeader("acme"), data: {"invoice_ref":"INV-1001","amount":100,"internal_note":"dup"} });
    expect(res.status(), 'status code').toBe(400);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
  });

  test("create-invoice-unauthenticated-401 — raising an invoice without a token is unauthorized", async ({ request }) => {
    const res = await request.post("/invoices/v1", { headers: await authHeader("none"), data: {"invoice_ref":"INV-4001","amount":1,"internal_note":"x"} });
    expect(res.status(), 'status code').toBe(401);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
  });

  test("get-invoice-owner-200 — owner retrieves its own invoice with the internal note", async ({ request }) => {
    const res = await request.get("/invoices/v1/INV-1001", { headers: await authHeader("acme") });
    expect(res.status(), 'status code').toBe(200);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "invoice_ref" in response body').toHaveProperty("invoice_ref");
    expect(body, 'expected key "amount" in response body').toHaveProperty("amount");
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "internal_note" in response body').toHaveProperty("internal_note");
    expect(body, 'expected key "owner" in response body').toHaveProperty("owner");
  });

  test("get-invoice-unauthenticated-401 — retrieving an invoice without a token is unauthorized", async ({ request }) => {
    const res = await request.get("/invoices/v1/INV-1001", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(401);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
  });

  test("get-invoice-nonexistent-404 — a reference the account cannot see is 404", async ({ request }) => {
    const res = await request.get("/invoices/v1/INV-DOES-NOT-EXIST-0000", { headers: await authHeader("acme") });
    expect(res.status(), 'status code').toBe(404);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
  });
});
