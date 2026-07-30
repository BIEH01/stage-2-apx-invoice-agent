import { request as pwRequest } from "@playwright/test";
import { BASE_URL, warmTokens } from "./client.ts";

/**
 * Runs once before the whole suite.
 *
 * 1. GET /createdb returns the service to its seeded state, so every
 *    `playwright test` invocation starts from the same known point. This is
 *    what makes the three required runs directly comparable: run N does not
 *    inherit invoices created by run N-1.
 * 2. Warm the auth tokens for the three seed accounts so the (synchronous)
 *    authHeader() helper used by generated specs always has a token to hand.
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
