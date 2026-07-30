// GENERATED FILE — do not edit by hand.
// Live LLM output from llama-3.3-70b-versatile, validated against the contract.
// Group: users. Cases: 20.
// Regenerate with: npm run generate  (live LLM)  or  npm run generate:offline
import { test, expect } from '@playwright/test';
import { authHeader } from '../helpers/client.ts';
import { expectContractShape } from '../helpers/contract.ts';

test.describe("contract: users", () => {

  test("get-all-users-200 — retrieves all users", async ({ request }) => {
    const res = await request.get("/users/v1", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(200);
    await expectContractShape(res, "api_views.users.get_all_users", 200);
  });

  test("register-user-200 — registers a new account", async ({ request }) => {
    const res = await request.post("/users/v1/register", { headers: await authHeader("none"), data: {"username":"newuser","password":"NewUser!2024","email":"newuser@example.com"} });
    expect(res.status(), 'status code').toBe(200);
    await expectContractShape(res, "api_views.users.register_user", 200);
  });

  test("register-user-400 — missing required fields", async ({ request }) => {
    const res = await request.post("/users/v1/register", { headers: await authHeader("none"), data: {"username":"newuser"} });
    expect(res.status(), 'status code').toBe(400);
    await expectContractShape(res, "api_views.users.register_user", 400);
  });

  test("login-user-200 — obtains an auth token", async ({ request }) => {
    const res = await request.post("/users/v1/login", { headers: await authHeader("none"), data: {"username":"acme.ops","password":"AcmeOps!2024"} });
    expect(res.status(), 'status code').toBe(200);
    await expectContractShape(res, "api_views.users.login_user", 200);
    const body = await res.json().catch(() => ({}));
    expect(body, 'expected key "auth_token" in response body').toHaveProperty("auth_token");
  });

  test("login-user-400 — missing required fields", async ({ request }) => {
    const res = await request.post("/users/v1/login", { headers: await authHeader("none"), data: {"username":"acme.ops"} });
    expect(res.status(), 'status code').toBe(400);
    await expectContractShape(res, "api_views.users.login_user", 400);
  });

  test("login-user-401 — invalid credentials", async ({ request }) => {
    const res = await request.post("/users/v1/login", { headers: await authHeader("none"), data: {"username":"acme.ops","password":"wrongpassword"} });
    expect(res.status(), 'status code').toBe(401);
    await expectContractShape(res, "api_views.users.login_user", 401);
  });

  test("refresh-token-200 — exchanges a live token for a new one", async ({ request }) => {
    const res = await request.post("/users/v1/refresh", { headers: await authHeader("acme") });
    expect(res.status(), 'status code').toBe(200);
    await expectContractShape(res, "api_views.users.refresh_token", 200);
  });

  test("refresh-token-401 — unauthenticated", async ({ request }) => {
    const res = await request.post("/users/v1/refresh", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(401);
    await expectContractShape(res, "api_views.users.refresh_token", 401);
  });

  test("get-me-200 — retrieves the authenticated account", async ({ request }) => {
    const res = await request.get("/me", { headers: await authHeader("acme") });
    expect(res.status(), 'status code').toBe(200);
    await expectContractShape(res, "api_views.users.me", 200);
  });

  test("get-me-401 — unauthenticated", async ({ request }) => {
    const res = await request.get("/me", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(401);
    await expectContractShape(res, "api_views.users.me", 401);
  });

  test("get-user-by-username-200 — retrieves an account by username", async ({ request }) => {
    const res = await request.get("/users/v1/acme.ops", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(200);
    await expectContractShape(res, "api_views.users.get_by_username", 200);
  });

  test("get-user-by-username-404 — unknown account", async ({ request }) => {
    const res = await request.get("/users/v1/no.such.user", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(404);
    await expectContractShape(res, "api_views.users.get_by_username", 404);
  });

  test("delete-user-401 — unauthenticated", async ({ request }) => {
    const res = await request.delete("/users/v1/acme.ops", { headers: await authHeader("none") });
    expect(res.status(), 'status code').toBe(401);
    await expectContractShape(res, "api_views.users.delete_user", 401);
  });

  test("delete-user-404 — unknown account", async ({ request }) => {
    const res = await request.delete("/users/v1/no.such.user", { headers: await authHeader("admin") });
    expect(res.status(), 'status code').toBe(404);
    await expectContractShape(res, "api_views.users.delete_user", 404);
  });

  test("update-email-204 — updates the authenticated account's email", async ({ request }) => {
    const res = await request.put("/users/v1/suite.throwaway/email", { headers: await authHeader("throwaway"), data: {"email":"newemail@example.com"} });
    expect(res.status(), 'status code').toBe(204);
    await expectContractShape(res, "api_views.users.update_email", 204);
  });

  test("update-email-400 — missing required fields", async ({ request }) => {
    const res = await request.put("/users/v1/suite.throwaway/email", { headers: await authHeader("throwaway") });
    expect(res.status(), 'status code').toBe(400);
    await expectContractShape(res, "api_views.users.update_email", 400);
  });

  test("update-email-401 — unauthenticated", async ({ request }) => {
    const res = await request.put("/users/v1/acme.ops/email", { headers: await authHeader("none"), data: {"email":"newemail@example.com"} });
    expect(res.status(), 'status code').toBe(401);
    await expectContractShape(res, "api_views.users.update_email", 401);
  });

  test("update-password-204 — updates the authenticated account's password", async ({ request }) => {
    const res = await request.put("/users/v1/suite.throwaway/password", { headers: await authHeader("throwaway"), data: {"password":"SuiteThrowaway!2024"} });
    expect(res.status(), 'status code').toBe(204);
    await expectContractShape(res, "api_views.users.update_password", 204);
  });

  test("update-password-400 — missing required fields", async ({ request }) => {
    const res = await request.put("/users/v1/suite.throwaway/password", { headers: await authHeader("throwaway") });
    expect(res.status(), 'status code').toBe(400);
    await expectContractShape(res, "api_views.users.update_password", 400);
  });

  test("update-password-401 — unauthenticated", async ({ request }) => {
    const res = await request.put("/users/v1/acme.ops/password", { headers: await authHeader("none"), data: {"password":"NewPassword!2024"} });
    expect(res.status(), 'status code').toBe(401);
    await expectContractShape(res, "api_views.users.update_password", 401);
  });
});
