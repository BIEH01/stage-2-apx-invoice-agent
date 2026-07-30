import { request as pwRequest } from "@playwright/test";
import { BASE_URL, registerThrowawayAccount, warmTokens } from "./client.ts";

/**
 * Runs once before the whole suite.
 *
 * 1. GET /createdb returns the service to its seeded state, so every
 *    `playwright test` invocation starts from the same known point. This is
 *    what makes the three required runs directly comparable: run N does not
 *    inherit invoices created by run N-1.
 * 2. Register `suite.throwaway`. The reseed above deletes it, so this has to
 *    come after. It is the only account generated cases may point a password
 *    or email change at; pointing one at a seed account instead poisons every
 *    later login in the run.
 * 3. Log in as every account once. This does NOT prime anything the
 *    tests use — globalSetup runs in the main process and tests run in
 *    workers, so nothing cached here is visible to them (that mistaken
 *    assumption is exactly what broke the previous version of this suite).
 *    It is kept purely as an up-front check that the credentials hard-coded in
 *    client.ts still match the service, so a drift fails once, loudly, here
 *    instead of as a scattered cascade of 401s later.
 */
export default async function globalSetup() {
  const ctx = await pwRequest.newContext({ baseURL: BASE_URL });

  // SKIP_RESET=1 runs the suite against whatever the previous run left behind.
  // Not for normal use — it exists so the claim in REPORT.md that the reset is
  // what makes three consecutive runs identical can be checked rather than
  // taken on trust. Run it twice with this set and the second run diverges.
  if (process.env.SKIP_RESET === "1") {
    console.log(
      "[global-setup] SKIP_RESET=1 — not reseeding. State carries over from " +
        "the previous run; divergence from here is expected and is the point.",
    );
  } else {
    const res = await ctx.get("/createdb");
    if (res.status() !== 200) {
      const text = await res.text();
      await ctx.dispose();
      throw new Error(`createdb failed with ${res.status()}: ${text}`);
    }
  }
  await ctx.dispose();

  await registerThrowawayAccount();
  await warmTokens();
  console.log(
    "[global-setup] database reseeded, throwaway account registered, credentials checked",
  );
}
