import { Catalog, Operation, opKey } from "./openapi.ts";
import { AuthActor, RejectedCase, TestCase } from "./types.ts";

const VALID_ACTORS: AuthActor[] = [
  "none",
  "acme",
  "globex",
  "admin",
  "invalid",
];

/**
 * The gate between "what the model said" and "what we are willing to run".
 *
 * A generated case is only accepted if every claim it makes can be checked
 * against the catalog we extracted ourselves. Anything the model invented — an
 * endpoint that is not in the contract, a status code the contract does not
 * document for that operation, a malformed shape — is dropped, with the reason
 * recorded so it shows up in the manifest and the report rather than silently
 * disappearing.
 *
 * We drop rather than repair. Repairing a hallucinated case would mean guessing
 * what the model "meant", which reintroduces exactly the unreliability we are
 * trying to remove. A dropped case is visible and countable; a silently
 * rewritten one is neither.
 */
export function validateCases(
  cases: TestCase[],
  catalog: Catalog,
): { accepted: TestCase[]; rejected: RejectedCase[] } {
  const byKey = new Map<string, Operation>();
  for (const op of catalog.operations) byKey.set(opKey(op.method, op.path), op);

  const accepted: TestCase[] = [];
  const rejected: RejectedCase[] = [];
  const seenIds = new Set<string>();

  for (const c of cases) {
    const reasons: string[] = [];

    // 1. Structural sanity.
    if (!c.id || typeof c.id !== "string") reasons.push("missing id");
    if (!c.method || !c.path) reasons.push("missing method or path");
    if (typeof c.expectedStatus !== "number") {
      reasons.push("expectedStatus is not a number");
    }

    // 2. The (method, path) pair must exist in the contract.
    const op = c.method && c.path ? byKey.get(opKey(c.method, c.path)) : undefined;
    if (!op) {
      reasons.push(
        `hallucinated endpoint: ${c.method} ${c.path} is not in the contract`,
      );
    }

    if (op) {
      // 3. The asserted status must be documented for THIS operation.
      if (!op.documentedStatuses.includes(c.expectedStatus)) {
        reasons.push(
          `undocumented status: ${c.expectedStatus} is not listed for ${opKey(
            op.method,
            op.path,
          )} (documented: ${op.documentedStatuses.join(", ")})`,
        );
      }

      // 4. Path params must be fully supplied.
      for (const p of op.pathParams) {
        if (!c.pathParams || !(p in c.pathParams)) {
          reasons.push(`missing path param: ${p}`);
        }
      }

      // 5. A secured endpoint hit with a real actor should assert a success-ish
      //    code, and one hit with none/invalid should assert 401. We do not
      //    hard-fail on this (the model may have a valid documented negative),
      //    but a real-actor case asserting 401 is almost always a mistake.
      if (
        op.requiresAuth &&
        (c.auth === "acme" || c.auth === "globex" || c.auth === "admin") &&
        c.expectedStatus === 401
      ) {
        reasons.push(
          "real actor asserting 401 on a secured endpoint (likely wrong)",
        );
      }
    }

    // 6. Auth actor must be one we know how to produce.
    if (!VALID_ACTORS.includes(c.auth)) {
      reasons.push(`unknown auth actor: ${String(c.auth)}`);
    }

    // 7. De-duplicate by id.
    if (c.id && seenIds.has(c.id)) {
      reasons.push(`duplicate id: ${c.id}`);
    }

    if (reasons.length > 0) {
      rejected.push({ case: c, reasons });
    } else {
      seenIds.add(c.id);
      accepted.push(c);
    }
  }

  return { accepted, rejected };
}
