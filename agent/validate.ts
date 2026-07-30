import { Catalog, Operation, opKey } from "./openapi.ts";
import { AuthActor, RejectedCase, TestCase } from "./types.ts";

const VALID_ACTORS: AuthActor[] = [
  "none",
  "acme",
  "globex",
  "admin",
  "invalid",
  "throwaway",
];

/** The account credential-mutating cases are required to target. */
const THROWAWAY_USERNAME = "suite.throwaway";

/**
 * Accounts the harness itself authenticates as (see tests/helpers/client.ts).
 * Their credentials are fixed, so a case that mutates one poisons every later
 * login in the same run.
 */
const SEED_USERNAMES = new Set(["acme.ops", "globex.ops", "billing.admin"]);

/** Operations that rewrite the credentials of whatever account they target. */
const CREDENTIAL_MUTATING_PATHS = new Set([
  "/users/v1/{username}/password",
  "/users/v1/{username}/email",
]);

/**
 * Reset endpoint. Legitimate to call once, from global setup — never from
 * inside a test, where it wipes state the rest of the run depends on.
 */
const RESET_PATH = "/createdb";

/** Account deletion. Destructive to any account the rest of the run needs. */
const DELETE_USER_PATH = "/users/v1/{username}";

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
    //
    //    `group` and `operationId` matter as much as the rest even though
    //    neither affects whether a case runs: `group` decides which spec file
    //    the case is written to, and `operationId` is what the manifest counts
    //    coverage with. A case missing them still executes, so an earlier
    //    version of this validator let them through — and the result was every
    //    case landing in a misc.spec.ts with the manifest reporting all 14
    //    operations as uncovered. A suite that lies about its own coverage is
    //    worse than one that is visibly short.
    if (!c.id || typeof c.id !== "string") reasons.push("missing id");
    if (!c.group || typeof c.group !== "string") reasons.push("missing group");
    if (!c.operationId || typeof c.operationId !== "string") {
      reasons.push("missing operationId");
    }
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
      // 2a. operationId and group must be the catalog's own values for this
      //     endpoint, not merely non-empty. A plausible-looking operationId
      //     that does not exist would be counted as covering an operation that
      //     nothing tests.
      if (c.operationId && c.operationId !== op.operationId) {
        reasons.push(
          `operationId "${c.operationId}" does not match the catalog entry ` +
            `for ${opKey(op.method, op.path)} (expected "${op.operationId}")`,
        );
      }
      if (c.group && c.group !== op.tag) {
        reasons.push(
          `group "${c.group}" does not match the contract tag for ` +
            `${opKey(op.method, op.path)} (expected "${op.tag}")`,
        );
      }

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

    // 6a. Order-safety: reject anything that resets the database mid-run.
    //     /createdb is a documented operation, so rules 2 and 3 wave it through
    //     — it is legitimate against the contract and destructive against the
    //     suite. Global setup calls it exactly once, before any test file runs.
    if (c.path === RESET_PATH) {
      reasons.push(
        "calls GET /createdb, which reseeds the database mid-run and wipes " +
          "state later test files depend on (global setup already resets once)",
      );
    }

    // 6b. Order-safety: reject anything that rewrites a seed account's
    //     credentials. The harness logs in as these accounts with fixed
    //     passwords, so mutating one turns every later login into a 401 that
    //     reads like a service bug. Cover these operations against a throwaway
    //     account the case registers itself.
    //     Only cases that would actually succeed are blocked. A case with
    //     auth "none" or "invalid" is a negative test asserting 401 — it
    //     mutates nothing and is worth keeping.
    //
    //     Both the actor AND the path have to be the throwaway. The contract
    //     says these operations update "the account the token belongs to",
    //     which leaves it open whether the {username} in the path is honoured
    //     at all; requiring both means the case is safe either way.
    const isRealActor = c.auth !== "none" && c.auth !== "invalid";

    // 6c. Order-safety: reject a delete that would actually remove an account
    //     the rest of the run depends on — a seed account, or the throwaway
    //     the credential-mutating cases authenticate as. The model reaches for
    //     the throwaway here precisely because it was told the account is
    //     disposable, which makes this worth enforcing rather than explaining.
    //
    //     The documented 200 for this operation is consequently NOT covered by
    //     the generated suite. Reaching it needs a victim account registered by
    //     one case and deleted by another, which is a cross-test ordering
    //     dependency; a disclosed coverage gap beats a flaky test. The 401 and
    //     404 paths are still covered, and REPORT.md records the gap.
    if (
      c.method === "DELETE" &&
      c.path === DELETE_USER_PATH &&
      isRealActor &&
      c.pathParams?.username &&
      (SEED_USERNAMES.has(c.pathParams.username) ||
        c.pathParams.username === THROWAWAY_USERNAME)
    ) {
      reasons.push(
        `deletes account "${c.pathParams.username}", which the harness needs ` +
          "for the rest of the run. Cover this operation's 401 and 404 paths " +
          "instead; its 200 is a disclosed coverage gap",
      );
    }

    const mutatesCredentials =
      CREDENTIAL_MUTATING_PATHS.has(c.path) && isRealActor;

    if (mutatesCredentials) {
      const target = c.pathParams?.username;
      if (target && SEED_USERNAMES.has(target)) {
        reasons.push(
          `mutates the credentials of seed account "${target}" via ` +
            `${c.method} ${c.path}; the harness authenticates as that account, ` +
            `so later logins in the same run would fail. Target ` +
            `"${THROWAWAY_USERNAME}" with auth "throwaway" instead`,
        );
      } else if (target !== THROWAWAY_USERNAME || c.auth !== "throwaway") {
        reasons.push(
          `credential-mutating case must target "${THROWAWAY_USERNAME}" with ` +
            `auth "throwaway" (got username "${String(target)}", auth ` +
            `"${String(c.auth)}"); that is the only account the harness ` +
            "registers for this purpose",
        );
      }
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
