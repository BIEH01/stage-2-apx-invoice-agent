/**
 * The schema the LLM must emit. It emits *test intent as data*, never
 * TypeScript. A fixed renderer (render.ts) turns each TestCase into a
 * Playwright `test()`. This is what stops the model from producing something
 * "plausible but not executable": it never writes the harness, the request
 * plumbing, or the assertions' mechanics — only the parameters of a check
 * whose shape we control.
 */

export type AuthActor =
  | "none" // send no Authorization header
  | "acme" // Bearer token for acme.ops
  | "globex" // Bearer token for globex.ops
  | "admin" // Bearer token for billing.admin
  | "invalid" // a syntactically-plausible but bogus token
  /**
   * Bearer token for suite.throwaway, an account global setup registers after
   * reseeding. It exists so the credential-mutating operations
   * (PUT .../password, PUT .../email) can be covered against an account nobody
   * else authenticates as. Mutating a seed account instead breaks every later
   * login in the same run — see validate.ts rule 6b.
   */
  | "throwaway";

export interface TestCase {
  /** kebab-case unique id, e.g. "login-valid-credentials" */
  id: string;
  /** which committed spec file this case lands in; one of the contract tags */
  group: string;
  operationId: string;
  method: "GET" | "POST" | "PUT" | "DELETE";
  /** MUST be a templated path copied verbatim from the catalog */
  path: string;
  description: string;
  auth: AuthActor;
  /** values substituted into templated path params, e.g. { username: "acme.ops" } */
  pathParams?: Record<string, string>;
  /** JSON request body, if the operation takes one */
  body?: Record<string, unknown> | null;
  /** the single status code this case asserts */
  expectedStatus: number;
  /**
   * top-level keys expected to be present in a JSON response body.
   * Kept intentionally shallow: we assert structure, not exact values, to
   * avoid brittle over-specification the model tends to invent.
   */
  assertBodyContains?: string[];
}

export interface GenerationOutput {
  cases: TestCase[];
}

export interface RejectedCase {
  case: TestCase;
  reasons: string[];
}

/** What one round-trip to the model produced, and what the validator said. */
export interface GenerationAttempt {
  /** Which contract tag this attempt was generating for. */
  tag?: string;
  attempt: number;
  proposed: number;
  /** How many of this attempt's cases survived validation. */
  accepted: number;
  /** How many were still invalid after this attempt. */
  rejected: number;
  rejectionReasons: string[];
}

export interface Manifest {
  generatedAt: string;
  model: string;
  specTitle: string;
  specVersion: string;
  operationsInContract: number;
  casesProposed: number;
  casesAccepted: number;
  casesRejected: number;
  /**
   * Per-attempt record. Present only for live generation — the offline
   * renderer makes no model calls, so it has nothing to report here.
   */
  attempts?: GenerationAttempt[];
  /**
   * Tags whose generation could not be completed at all. Present so a partial
   * run reads as partial: the operations in a failed tag show up in
   * operationsUncovered, and this says why.
   */
  failedTags?: Array<{ tag: string; error: string }>;
  /** operationIds that ended up with at least one accepted case */
  operationsCovered: string[];
  /** operationIds with no accepted case (a coverage gap worth reporting) */
  operationsUncovered: string[];
}
