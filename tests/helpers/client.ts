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
 * Builds the headers for a request as a given actor. Synchronous by design so
 * the generated specs stay simple; tokens are warmed lazily on first use via
 * a tiny synchronous cache primed in globalSetup would be nicer, but Playwright
 * fixtures make async the honest choice — so this returns a header object using
 * a token that must already be cached. globalSetup warms all three.
 */
export function authHeader(actor: AuthActor): Record<string, string> {
  const base = { "Content-Type": "application/json" };
  if (actor === "none") return base;
  if (actor === "invalid") {
    return { ...base, Authorization: `Bearer ${INVALID_TOKEN}` };
  }
  const token = tokenCache.get(actor);
  if (!token) {
    throw new Error(
      `no cached token for "${actor}". globalSetup should have warmed it.`,
    );
  }
  return { ...base, Authorization: `Bearer ${token}` };
}

export async function warmTokens(): Promise<void> {
  await Promise.all(
    (Object.keys(CREDENTIALS) as (keyof typeof CREDENTIALS)[]).map(loginToken),
  );
}

export { BASE_URL };
