// GENERATED FILE — do not edit by hand.
// Live LLM output from llama-3.3-70b-versatile, validated against the contract.
// Group: invoices. Cases: 7.
// Regenerate with: npm run generate  (live LLM)  or  npm run generate:offline
import { test, expect } from '@playwright/test';
import { authHeader } from '../helpers/client.ts';
import { expectContractShape } from '../helpers/contract.ts';

test.describe("contract: invoices", () => {

  test("get-all-invoices-200 — retrieve all invoices", async ({ request }) => {
    const res = await request.get("/invoices/v1", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(200);
    await expectContractShape(res, "api_views.invoices.get_all_invoices", 200);
  });

  test("add-new-invoice-200 — add new invoice", async ({ request }) => {
    const res = await request.post("/invoices/v1", { headers: await authHeader("acme"), data: {"invoice_ref":"INV-1234","amount":100,"internal_note":"Test invoice"} });
    expect(res.status(), 'status code').toBe(200);
    await expectContractShape(res, "api_views.invoices.add_new_invoice", 200);
  });

  test("add-new-invoice-401 — add new invoice without auth", async ({ request }) => {
    const res = await request.post("/invoices/v1", { headers: await authHeader("none"), data: {"invoice_ref":"INV-1234","amount":100,"internal_note":"Test invoice"} });
    expect(res.status(), 'status code').toBe(401);
    await expectContractShape(res, "api_views.invoices.add_new_invoice", 401);
  });

  test("add-new-invoice-400 — add new invoice with missing fields", async ({ request }) => {
    const res = await request.post("/invoices/v1", { headers: await authHeader("acme"), data: {"invoice_ref":"INV-1234"} });
    expect(res.status(), 'status code').toBe(400);
    await expectContractShape(res, "api_views.invoices.add_new_invoice", 400);
  });

  test("get-by-ref-200 — get invoice by ref", async ({ request }) => {
    const res = await request.get("/invoices/v1/INV-1001", { headers: await authHeader("acme") });
    expect(res.status(), 'status code').toBe(200);
    await expectContractShape(res, "api_views.invoices.get_by_ref", 200);
  });

  test("get-by-ref-401 — get invoice by ref without auth", async ({ request }) => {
    const res = await request.get("/invoices/v1/INV-1001", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(401);
    await expectContractShape(res, "api_views.invoices.get_by_ref", 401);
  });

  test("get-by-ref-404 — get non-existent invoice by ref", async ({ request }) => {
    const res = await request.get("/invoices/v1/INV-9999", { headers: await authHeader("acme") });
    expect(res.status(), 'status code').toBe(404);
    await expectContractShape(res, "api_views.invoices.get_by_ref", 404);
  });
});
