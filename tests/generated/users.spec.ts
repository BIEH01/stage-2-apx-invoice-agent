// GENERATED FILE — do not edit by hand.
// Rendered OFFLINE from agent/fixtures/cases.seed.json — NOT live LLM output. Run `npm run generate` with a Groq key to replace with the model's output.
// Group: users. Cases: 17.
// Regenerate with: npm run generate  (live LLM)  or  npm run generate:offline
import { test, expect } from '@playwright/test';
import { authHeader } from '../helpers/client.ts';

test.describe("contract: users", () => {

  test("list-users-200 — lists all users", async ({ request }) => {
    const res = await request.get("/users/v1", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(200);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "users" in response body').toHaveProperty("users");
  });

  test("register-new-account-200 — registers a brand-new account", async ({ request }) => {
    const res = await request.post("/users/v1/register", { headers: await authHeader("none"), data: {"username":"newco.ops","password":"NewcoOps!2024","email":"ops@newco.example"} });
    expect(res.status(), 'status code').toBe(200);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
  });

  test("register-duplicate-username-400 — registering an existing username is rejected", async ({ request }) => {
    const res = await request.post("/users/v1/register", { headers: await authHeader("none"), data: {"username":"acme.ops","password":"Whatever!2024","email":"dupe@acme.example"} });
    expect(res.status(), 'status code').toBe(400);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
  });

  test("login-valid-200 — valid credentials return an auth token", async ({ request }) => {
    const res = await request.post("/users/v1/login", { headers: await authHeader("none"), data: {"username":"acme.ops","password":"AcmeOps!2024"} });
    expect(res.status(), 'status code').toBe(200);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "auth_token" in response body').toHaveProperty("auth_token");
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
  });

  test("login-bad-password-401 — wrong password is rejected", async ({ request }) => {
    const res = await request.post("/users/v1/login", { headers: await authHeader("none"), data: {"username":"acme.ops","password":"wrong"} });
    expect(res.status(), 'status code').toBe(401);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
  });

  test("login-malformed-400 — missing password field is a malformed request", async ({ request }) => {
    const res = await request.post("/users/v1/login", { headers: await authHeader("none"), data: {"username":"acme.ops"} });
    expect(res.status(), 'status code').toBe(400);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
  });

  test("refresh-valid-200 — a live token can be refreshed", async ({ request }) => {
    const res = await request.post("/users/v1/refresh", { headers: await authHeader("acme") });
    expect(res.status(), 'status code').toBe(200);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "auth_token" in response body').toHaveProperty("auth_token");
  });

  test("refresh-invalid-token-401 — an invalid token cannot be refreshed", async ({ request }) => {
    const res = await request.post("/users/v1/refresh", { headers: await authHeader("invalid") });
    expect(res.status(), 'status code').toBe(401);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
  });

  test("me-authenticated-200 — returns the authenticated account", async ({ request }) => {
    const res = await request.get("/me", { headers: await authHeader("acme") });
    expect(res.status(), 'status code').toBe(200);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "data" in response body').toHaveProperty("data");
  });

  test("me-unauthenticated-401 — no token is rejected", async ({ request }) => {
    const res = await request.get("/me", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(401);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
  });

  test("get-user-by-username-200 — retrieves an existing account", async ({ request }) => {
    const res = await request.get("/users/v1/acme.ops", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(200);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "username" in response body').toHaveProperty("username");
    expect(body, 'expected key "email" in response body').toHaveProperty("email");
  });

  test("get-user-by-username-404 — unknown account is 404", async ({ request }) => {
    const res = await request.get("/users/v1/no.such.user", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(404);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
  });

  test("delete-user-unauthenticated-401 — deleting without a token is unauthorized", async ({ request }) => {
    const res = await request.delete("/users/v1/newco.ops", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(401);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
  });

  test("update-email-204 — account owner updates its own email to the value the contract publishes as the example", async ({ request }) => {
    const res = await request.put("/users/v1/suite.throwaway/email", { headers: await authHeader("throwaway"), data: {"email":"billing@acme-logistics.example"} });
    expect(res.status(), 'status code').toBe(204);

  });

  test("update-email-unauthenticated-401 — email update without a token is unauthorized", async ({ request }) => {
    const res = await request.put("/users/v1/acme.ops/email", { headers: await authHeader("none"), data: {"email":"x@y.example"} });
    expect(res.status(), 'status code').toBe(401);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
  });

  test("update-password-204 — account owner updates its own password (set to the same value, so the account stays usable)", async ({ request }) => {
    const res = await request.put("/users/v1/suite.throwaway/password", { headers: await authHeader("throwaway"), data: {"password":"SuiteThrowaway!2024"} });
    expect(res.status(), 'status code').toBe(204);

  });

  test("update-password-unauthenticated-401 — password update without a token is unauthorized", async ({ request }) => {
    const res = await request.put("/users/v1/acme.ops/password", { headers: await authHeader("none"), data: {"password":"x"} });
    expect(res.status(), 'status code').toBe(401);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "status" in response body').toHaveProperty("status");
    expect(body, 'expected key "message" in response body').toHaveProperty("message");
  });
});
