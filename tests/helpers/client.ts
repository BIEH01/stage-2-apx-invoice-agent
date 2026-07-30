import { request as pwRequest } from "@playwright/test";
import type { AuthActor } from "../../agent/types.ts";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:9080";

const CREDENTIALS: Record<
  Exclude<AuthActor, "none" | "invalid">,
  { username: string; password: string }
> = {
  acme: { username: "acme.ops", password: "AcmeOps!2024" },
  globex: { username: "globex.ops", password: "GlobexOps!2024" },
  admin: { username: "billing.admin", password: "BillingAdmin!2024" },
};

// A syntactically-plausible JWT that the service has never issued.
const INVALID_TOKEN =
  "eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9." +
  "eyJleHAiOjE2NzAxNjA2MTcsImlhdCI6MTY3MDE2MDU1Nywic3ViIjoibm9ib2R5In0." +
  "invalidsignatureinvalidsignatureinvalidsignature";

/** Tokens are fetched once per process and reused across tests. */
const tokenCache = new Map<string, string>();

export async function loginToken(actor: keyof typeof CREDENTIALS): Promise<string> {
  if (tokenCache.has(actor)) return tokenCache.get(actor)!;
  const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
  const res = await ctx.post("/users/v1/login", {
    headers: { "Content-Type": "application/json" },
    data: CREDENTIALS[actor],
  });
  const bodyText = await res.text();
  if (res.status() !== 200) {
    await ctx.dispose();
    throw new Error(
      `login for ${actor} failed with ${res.status()}: ${bodyText}`,
    );
  }
  const token = JSON.parse(bodyText).auth_token as string;
  await ctx.dispose();
  tokenCache.set(actor, token);
  return token;
}

/**
 * Builds the headers for a request as a given actor.
 *
 * ASYNC ON PURPOSE. An earlier version of this helper was synchronous and read
 * from `tokenCache`, which globalSetup was expected to have filled. That does
 * not work: Playwright runs globalSetup in the main process and test bodies in
 * separate worker processes, so the worker imports a *fresh* copy of this
 * module with an empty cache. Every authenticated test died on
 * `no cached token for "acme"` before it could assert anything — 20 of 35.
 *
 * Logging in lazily, inside the worker, is what makes the cache meaningful:
 * `loginToken` memoises per worker process, so with `workers: 1` each actor
 * logs in exactly once per run and the token is reused from there.
 */
export async function authHeader(
  actor: AuthActor,
): Promise<Record<string, string>> {
  const base = { "Content-Type": "application/json" };
  if (actor === "none") return base;
  if (actor === "invalid") {
    return { ...base, Authorization: `Bearer ${INVALID_TOKEN}` };
  }
  return { ...base, Authorization: `Bearer ${await loginToken(actor)}` };
}

/**
 * Called from globalSetup. It no longer primes anything the workers can see —
 * it is kept as an early, loud check that the seed credentials in this file
 * still match the service, so a credentials drift fails once up front instead
 * of as a confusing cascade of 401s spread across the suite.
 */
export async function warmTokens(): Promise<void> {
  await Promise.all(
    (Object.keys(CREDENTIALS) as (keyof typeof CREDENTIALS)[]).map(loginToken),
  );
}

export { BASE_URL };
