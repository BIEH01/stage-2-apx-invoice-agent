# REPORT

> **How to read the placeholders.** Sections marked `⟨FILL AFTER RUNNING⟩`
> contain results that must come from running against the live service, which
> this report's author did not have running when scaffolding it. Every claim of
> *observed* behaviour must be filled from a real run before this report is
> submitted. Contract expectations and reproduction steps are complete as
> written. Nothing below asserts a service behaviour that has not been observed.

---

## 0. What gates the build, and why the security suite does not

The CI job goes green when the service stands up from a clean clone with no
secrets and the **contract-coverage** project passes. The **security**
(confidentiality) project runs in the same job but with `continue-on-error`, and
its result is always published as an artifact and surfaced in the job summary.

This is deliberate. The confidentiality property is the thing under
investigation; its pass/fail state *is* a finding. Letting a genuine
confidentiality failure turn the whole pipeline red would conflate "the test
infrastructure is broken" with "the service leaks" — the two outcomes the
assignment asks us hardest to keep apart. So the pipeline stays green on
infrastructure and reproducibility grounds, and the confidentiality result is
read from the published report. If the property holds, that project is green
too and nothing is hidden.

---

## 1. The property that matters: `internal_note` confidentiality

**Contract requirement.** `GET /invoices/v1/{invoice_ref}` returns the full
record including `internal_note` only to the owning account. For any other
account, a reference that belongs to someone else "must be indistinguishable
from one that does not exist" — same status, same body.

**Tests establishing it:** [`tests/security/internal-note-confidentiality.spec.ts`](tests/security/internal-note-confidentiality.spec.ts)

The suite checks, to the contract's requirement (not to observed behaviour):

1. Owner reads its own invoice → `200`, `internal_note` present.
2. `globex` reads `INV-1001` (owned by `acme`) → `404`, no `internal_note` in the body.
3. Foreign reference vs nonexistent reference → **identical status and identical body**.
4. Symmetric case: `acme` reading a `globex` invoice → `404`.
5. Admin (`billing.admin`) reading `acme`'s invoice → `404` (admin is privileged
   only for account deletion; the contract grants no cross-account read).
6. `GET /invoices/v1` list never contains `internal_note` or `amount`.
7. Unauthenticated read → `401`; invalid token → `401`.

**Reproduce:**

```bash
(cd apx-invoice-api && docker compose up -d --wait)
npm ci
npx playwright test --project=security
```

**What to look for (the failure modes this suite is built to catch):**

- **BOLA / cross-account read:** test 2 fails with the response being `200` and a
  body that contains `internal_note`. That means any authenticated account can
  read another account's confidential note by knowing (or guessing) a reference.
- **Enumeration oracle:** test 2 returns `404` (good) but test 3 fails because the
  foreign `404` differs from the nonexistent `404` — e.g. a distinct message like
  "not authorized" vs "not found", or a different status such as `403`. That
  still leaks *which references exist*, violating the "indistinguishable"
  requirement even without exposing the note.
- **Admin over-reach:** test 5 fails because the admin can read the note.

**Observed result:** ⟨FILL AFTER RUNNING⟩ — paste the `--project=security`
summary (pass/fail per test). For each failing test record:
- what you observed (status + body),
- the reproduction command (above, plus the specific `curl` below),
- what the contract says should happen instead,
- severity.

Focused manual reproduction for the headline case:

```bash
# acme's token, then globex asks for acme's invoice
ACME=$(curl -s -X POST localhost:9080/users/v1/login -H 'Content-Type: application/json' \
  -d '{"username":"acme.ops","password":"AcmeOps!2024"}' | jq -r .auth_token)
GLOBEX=$(curl -s -X POST localhost:9080/users/v1/login -H 'Content-Type: application/json' \
  -d '{"username":"globex.ops","password":"GlobexOps!2024"}' | jq -r .auth_token)

echo "owner:"     ; curl -s -o /dev/null -w "%{http_code}\n" localhost:9080/invoices/v1/INV-1001 -H "Authorization: Bearer $ACME"
echo "foreign:"   ; curl -s -w "\n%{http_code}\n" localhost:9080/invoices/v1/INV-1001 -H "Authorization: Bearer $GLOBEX"
echo "missing:"   ; curl -s -w "\n%{http_code}\n" localhost:9080/invoices/v1/INV-NOPE -H "Authorization: Bearer $GLOBEX"
```

If the "foreign" and "missing" outputs differ in any byte, that difference is the
finding.

**Severity guidance.** A cross-account read of `internal_note` (200 + note) is
**critical** — it is the exact property the service exists to protect. An
enumeration oracle (distinguishable 404s) is **medium-to-high**: no note leaks
but reference existence does.

---

## 2. Contract-coverage findings

Suite: [`tests/generated/`](tests/generated) (project `contract`). 26 cases
across all 14 documented operations (see `agent/out/manifest.json`).

For each case that fails, decide and record whether it is a **service** finding
or a **suite** finding, because that distinction is the point:

| Failing case | Observed | Contract says | Service or suite? | Severity |
|---|---|---|---|---|
| ⟨FILL AFTER RUNNING⟩ | | | | |

**Judgement calls baked into the generated suite** (worth noting because they
are where a "suite finding" could hide):

- `login-malformed-400` sends a body missing `password` and expects `400`. If the
  service returns `401` or `500` instead, confirm whether the contract's `400`
  for "malformed request body" is what the service actually does — this is a
  common place for a service to deviate. If the service is right and the
  contract wording is loose, that is a **suite** finding; fix the assertion and
  say so here.
- `create-invoice-duplicate-ref-400` relies on `acme` already owning `INV-1001`
  from the seed. It only holds because global setup reseeds first.
- The generated suite deliberately does **not** cover the admin-only
  `DELETE /users/v1/{username}` happy path (a `200`), only its `401`. Exercising
  the `200` needs a throwaway victim account and cross-test ordering; it was left
  out rather than made flaky. **Coverage gap, disclosed.**

**Assertions changed to make a test pass:** ⟨FILL AFTER RUNNING — list any, with
reasoning. If none, write "none."⟩

---

## 3. Three runs against a service not restarted between them

Command: `./scripts/three-runs.sh` (reseeds the DB before each run; does **not**
restart the container). Raw JSON saved under `run-artifacts/run-{1,2,3}.json`.

| Run | Contract pass/fail | Security pass/fail | Notes |
|---|---|---|---|
| 1 | ⟨FILL⟩ | ⟨FILL⟩ | |
| 2 | ⟨FILL⟩ | ⟨FILL⟩ | |
| 3 | ⟨FILL⟩ | ⟨FILL⟩ | |

**What moved, and why:** ⟨FILL AFTER RUNNING⟩

If nothing moved, say so and attribute the stability to the design:

- **State is normalised, not accumulated.** Global setup calls `GET /createdb`
  before every `playwright test`, so run 2 does not see invoices created by run
  1. The one mutating create-case uses a fresh reference (`INV-3001`) that the
  reseed removes each time. This is the single most likely source of run-to-run
  drift in a suite like this, and it is designed out.
- **Single worker.** The service is single-process (Flask dev server); `workers`
  is pinned to `1` so tests cannot race each other on shared state.
- **No retries.** `retries: 0`, so a first-attempt failure is recorded rather
  than masked. If a test is genuinely flaky, run 1–3 will show it.

If something *did* move, the usual suspects to check, in order:

1. **Token TTL.** `tokentimetolive` defaults to 300s. Tokens are warmed once in
   global setup and reused; a slow run that crosses 300s would start returning
   `401` on secured cases partway through. If you see auth failures appear only
   in a later run, this is why — and it is a **suite** property (token caching),
   not a service bug. Fix: refresh or re-warm tokens per run, or raise the TTL.
2. **Reseed not applied.** If you ran `npx playwright test` without global setup
   (e.g. pointed at a different config), the create-case's `INV-3001` would
   collide on the second run and return `400`. The provided script avoids this.
3. **A real nondeterministic service behaviour** — the interesting case. If a
   documented endpoint returns different results across runs with identical
   inputs and a clean DB, that is a **service** finding; capture both responses.

---

## 4. Where the LLM did the work, and where it did not

- The LLM (via Groq, `openai/gpt-oss-120b` by default) proposed the contract
  test cases as JSON. Its output was **not** trusted directly: `validate.ts`
  gates every case against the catalog parsed from the contract.
- Rejections from the last real generation run are in `agent/out/rejected.json`,
  counted in `agent/out/manifest.json`. ⟨After running `npm run generate`, note
  here how many cases the model proposed, how many were rejected, and the most
  common rejection reason — this is direct evidence of the model inventing
  endpoints or status codes and the guard catching it.⟩
- The confidentiality suite was written by hand. The model was explicitly
  instructed (see `agent/prompts/system.txt`, rule 7) not to attempt it, because
  a security property stated as "indistinguishable from one that does not exist"
  is not something a status-code-oriented generator establishes reliably.

## 5. Honesty ledger

- The committed `tests/generated/` in this repository was rendered by
  `npm run generate:offline` from `agent/fixtures/cases.seed.json` — a
  hand-checked, contract-valid seed set — **not** from a live model call, so a
  clean clone is CI-green without a key. The render and validation pipeline is
  identical to the live path; only the source of the cases differs. Running
  `npm run generate` with a Groq key replaces these files with the model's own
  output. ⟨If you regenerated for submission, say so here and note the model and
  date.⟩
