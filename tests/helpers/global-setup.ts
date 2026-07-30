import { request as pwRequest } from "@playwright/test";
import { BASE_URL, warmTokens } from "./client.ts";

/**
 * Runs once before the whole suite.
 *
 * 1. GET /createdb returns the service to its seeded state, so every
 *    `playwright test` invocation starts from the same known point. This is
 *    what makes the three required runs directly comparable: run N does not
 *    inherit invoices created by run N-1.
 * 2. Log in as all three seed accounts once. This does NOT prime anything the
 *    tests use — globalSetup runs in the main process and tests run in
 *    workers, so nothing cached here is visible to them (that mistaken
 *    assumption is exactly what broke the previous version of this suite).
 *    It is kept purely as an up-front check that the credentials hard-coded in
 *    client.ts still match the service, so a drift fails once, loudly, here
 *    instead of as a scattered cascade of 401s later.
 */
export default async function globalSetup() {
  const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
  const res = await ctx.get("/createdb");
  if (res.status() !== 200) {
    const text = await res.text();
    await ctx.dispose();
    throw new Error(`createdb failed with ${res.status()}: ${text}`);
  }
  await ctx.dispose();

  await warmTokens();
  console.log("[global-setup] database reseeded and tokens warmed");
}
