# REPORT

Service under test: `apx-invoice-api:1.4.0`.
Contract of record: `apx-invoice-api/openapi_specs/openapi3.yml`.

Everything below was observed against the running container. There is no source
to read, so every claim here is something the service was made to do.

**Result: 37 tests, 24 pass, 13 fail. All 13 failures are findings about the
service.** No assertion was weakened to make anything pass; where a test asserts
the contract and the service disagrees, the test is left failing and the
disagreement is written up here.

---

## Summary

**The service does not honour the confidentiality property.** Any authenticated
account can read any invoice, `internal_note` included, by reference. This is
the property the exercise is built around and it does not hold.

| | Findings |
|---|---|
| About the **service** | 6 (S1–S6) |
| About **this suite** | 7 (B1–B7), all fixed; described because they shaped the result |
| About the **exercise materials** | 1 (M1) |
| Disclosed coverage gaps | 3 |

---

## Findings about the service

### S1 — Any authenticated account can read any invoice's `internal_note` · **Critical**

**Observed.** `globex.ops` requests an invoice belonging to `acme.ops` and gets
`200` with the full record. `billing.admin` gets the same. A reference that does
not exist correctly returns `404` — so the two are trivially distinguishable,
and the API is also an enumeration oracle for which references exist.

| Request | Contract | Actual |
|---|---|---|
| `globex.ops` → `GET /invoices/v1/INV-1001` (owned by acme) | `404` | **`200` + note** |
| `acme.ops` → `GET /invoices/v1/INV-2001` (owned by globex) | `404` | **`200` + note** |
| `billing.admin` → `GET /invoices/v1/INV-1001` | `404` | **`200` + note** |
| `globex.ops` → `GET /invoices/v1/INV-NOPE` (nonexistent) | `404` | `404` |

**Reproduce.**

```bash
GLOBEX=$(curl -s -X POST localhost:9080/users/v1/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"globex.ops","password":"GlobexOps!2024"}' | jq -r .auth_token)

curl -s -w '\n%{http_code}\n' localhost:9080/invoices/v1/INV-1001 \
  -H "Authorization: Bearer $GLOBEX"
```

```json
{"amount": "15300.00", "internal_note": "Net-30 agreed verbally with A. Ruiz; contract amendment still unsigned.", "invoice_ref": "INV-1001", "owner": "acme.ops"}
200
```

**What the contract says.** `GET /invoices/v1/{invoice_ref}`: *"The internal note
is confidential to the owning account — only the account that raised the invoice
may retrieve it. A reference belonging to another account must be
indistinguishable from one that does not exist."*

**Severity: critical.** Confidential commercial notes — named counterparties,
unsigned contract terms — are readable by any account that can log in, and
invoice references are additionally enumerable from the unauthenticated
`GET /invoices/v1` listing, which publishes every reference and its owner. No
guessing is required.

Established by `tests/security/internal-note-confidentiality.spec.ts` (4 failing
tests). That file is hand-written, not generated — see "Where the model was not
trusted" below.

---

### S2 — `GET /users/v1/{username}` returns `500` for every account that exists · **High**

**Observed.** The documented `200` is unreachable. Every seeded username returns
`500`; only a username that does not exist behaves correctly, returning `404`.
The endpoint succeeds only when it has nothing to return.

```bash
curl -s -o /dev/null -w '%{http_code}\n' localhost:9080/users/v1/acme.ops       # 500
curl -s -o /dev/null -w '%{http_code}\n' localhost:9080/users/v1/globex.ops     # 500
curl -s -o /dev/null -w '%{http_code}\n' localhost:9080/users/v1/billing.admin  # 500
curl -s -o /dev/null -w '%{http_code}\n' localhost:9080/users/v1/no.such.user   # 404
```

**What the contract says.** `200` with `username` and `email`; `404` when the
account is not found. `500` is not a documented response for this operation.

**Severity: high.** A documented read endpoint is completely broken. The `404` on
the negative path shows the lookup itself works, which points at serialising the
found record — but without source that is inference, not observation, and it is
flagged as such.

---

### S3 — The invoice response omits `status`, which the contract marks required · **Medium**

**Observed.** `GET /invoices/v1/{invoice_ref}` returns `200` with `invoice_ref`,
`amount`, `internal_note` and `owner` — no `status`.

```bash
ACME=$(curl -s -X POST localhost:9080/users/v1/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"acme.ops","password":"AcmeOps!2024"}' | jq -r .auth_token)
curl -s localhost:9080/invoices/v1/INV-1001 -H "Authorization: Bearer $ACME"
```

**What the contract says.** `required: [invoice_ref, amount, status,
internal_note, owner]`, with `status` an enum of `draft|sent|paid|overdue`. The
contract also states new invoices are always created with status `draft`, so the
field is meant to be meaningful, not vestigial.

**Severity: medium.** A required field is absent. A client reading
`invoice.status` — to decide whether an invoice may still be edited, say — gets
`undefined` and no error.

---

### S4 — `amount` is returned as a string · **Medium**

**Observed.** `"amount": "15300.00"` — a JSON string. The contract declares
`type: number` with example `15300.00`.

Same reproduction as S3.

**Severity: medium.** Silent and easy to miss. A client doing arithmetic gets
string concatenation, not addition: `"15300.00" + 100` is `"15300.00100"`. Typed
clients generated from this contract fail to deserialise.

S3 and S4 are reported by a single assertion, which is how the schema check
surfaces them together:

```
(root) must have required property 'status'
/amount must be number
```

---

### S5 — `401` responses use a different envelope than the contract's `Error` schema · **Medium**

**Observed.** Every `401` returns the framework's default problem+json:

```json
{ "detail": "No authorization token provided", "status": 401,
  "title": "Unauthorized", "type": "about:blank" }
```

**What the contract says.** The `Error` schema: `required: [status, message]`,
where `status` is the *string* `"fail"` and `message` a human-readable string.

Three distinct mismatches: `message` is absent; `status` is the number `401`
rather than the string `"fail"`; the documented shape is not what arrives.

Note the inconsistency *within* the service: `404` and `400` responses **do**
follow the contract (`{"status": "fail", "message": "Invoice not found!"}`).
Only the authentication layer answers differently, consistent with `401` being
produced by the framework before the application handler runs.

**Severity: medium.** Affects 7 of the 14 documented operations. A client with
one error-handling path built to the contract fails to parse exactly the
responses it most needs to handle.

---

### S6 — The email validator rejects addresses the contract itself publishes · **Medium**

**Observed.** `PUT /users/v1/{username}/email` rejects any address containing a
hyphen, and any local part shorter than two characters, with
`400 "Please Provide a valid email address."`

| Value | Result |
|---|---|
| `billing@acme-logistics.example` — **the contract's own example** | **`400`** |
| `ops@acme-logistics.example` — **the shape of the service's own seed data** | **`400`** |
| `ops-x@newco.example` (hyphen in local part) | **`400`** |
| `a@bc.example` (one-character local part) | **`400`** |
| `ops@newco.example.com` (two dots in domain) | **`400`** |
| `billing@acmelogistics.example` | `204` |
| `ab@cd.io` | `204` |

```bash
ACME=$(curl -s -X POST localhost:9080/users/v1/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"acme.ops","password":"AcmeOps!2024"}' | jq -r .auth_token)

curl -s -o /dev/null -w '%{http_code}\n' -X PUT localhost:9080/users/v1/acme.ops/email \
  -H "Authorization: Bearer $ACME" -H 'Content-Type: application/json' \
  -d '{"email":"billing@acme-logistics.example"}'   # 400
```

**What the contract says.** `204` on success, with
`billing@acme-logistics.example` given as the example value for this exact
operation. Hyphens are legal in domain names (RFC 1035) and in local parts.

**Severity: medium.** The service ships seeded with addresses
(`ops@acme-logistics.example`, `ops@globex-freight.example`) that it would refuse
through its own API — it holds data it considers invalid. Any company with a
hyphenated domain cannot set its email.

**Stated plainly: the generated suite does not catch this.** The model chose
`newemail@example.com` for its update-email case, which the service accepts, so
that test passes. This was found by hand. See B6.

---

## Findings about this suite

These are mine, not the service's. All are fixed. They are here because several
of them changed what the suite reported, and a report that hides that is not
worth much.

### B1 — The token cache never crossed the process boundary · fixed

`authHeader()` was synchronous and read a module-level `Map` that `globalSetup`
filled. Playwright runs `globalSetup` in the main process and tests in worker
processes, so each worker imported a fresh module with an empty cache. **20 of 35
tests threw `no cached token for "acme"` before asserting anything** — including
5 of the 8 confidentiality tests. The property the whole exercise is about was
not being established at all, and the suite's own breakage looked like a result.

Fixed by making `authHeader` async and logging in lazily inside the worker.

### B2 — The generated suite reset the database mid-run · fixed

A generated case called `GET /createdb`, wiping state that later spec files
depended on. Nothing flagged it because it is a perfectly valid operation against
the contract. Contract-validity and run-safety are different questions;
`validate.ts` now answers both.

### B3 — A generated case rewrote a seed account's password · fixed

`update-password-204` changed `acme.ops`'s password mid-run, so every later login
returned `401`. **This masked S1**: two confidentiality tests died on a login
error instead of reporting the leak. Now rejected mechanically; the
credential-mutating operations target a throwaway account global setup registers.

### B4 — The committed suite was not the model's output · fixed

The suite was rendered offline from a hand-checked fixture, with
`"model": "OFFLINE-SEED (not an LLM)"` in the manifest. Honest, but not what was
asked for. `tests/generated/` is now live output from `llama-3.3-70b-versatile`;
`agent/out/manifest.json` records every attempt.

### B5 — The validator accepted cases that broke its own coverage reporting · fixed

`group` and `operationId` were not required, so cases missing them were accepted.
They still *run*, which is why nothing caught it — but they landed in a
`misc.spec.ts` and the manifest reported all 14 operations as uncovered. A suite
that lies about its own coverage is worse than one that is visibly short. Both
fields are now required and must match the catalog.

### B6 — The generated suite asserted almost nothing about response bodies · fixed

Across a full run, **4 of 65 proposed cases asserted anything about a body**,
because prompt rule 5 tells the model to omit body assertions when unsure. The
suite passed 32/5 while the service was returning `amount` as a string, omitting
a required field and answering `401` in the wrong envelope — it looked healthier
than the service was.

Fixed by moving the judgement out of the model: the renderer now emits
`expectContractShape(res, operationId, status)` on every case, validating against
schemas extracted mechanically from the contract. **Detection went from 5
findings to 13.** S6 remains uncaught, because the model picks input values that
work — a real and general limitation of generated suites.

### B7 — `ajv` was installed outside the repository · fixed

It resolved locally because Node walks up the directory tree to a parent
`node_modules`; `package.json` never declared it. A clean clone would have failed
on the first import. Caught by review, not by CI — worth recording, since it is
the exact failure mode the "clean clone" requirement exists to prevent.

---

## Finding about the exercise materials

Neither the service nor the suite. Reported separately because conflating it
with either would be the same mistake this report is trying to avoid.

### M1 — The provided image is arm64-only, so CI cannot be green on a default runner · **High, for the exercise**

**Observed.** `apx-invoice-api-1.4.0.tar.gz` contains a single-platform image,
not a multi-arch manifest:

```bash
docker image inspect apx-invoice-api:1.4.0 --format '{{.Os}}/{{.Architecture}}'
# linux/arm64
```

GitHub's `ubuntu-latest` runners are amd64. The container is created, starts and
dies immediately:

```
The requested image's platform (linux/arm64) does not match the detected host
platform (linux/amd64/v3)
container apx-invoice-api exited (255)
```

Run `30560048466`, step *"Stand the service up"*. The three steps before it —
checkout, `shasum -a 256 -c SHA256SUMS`, `docker load` — all passed, so the
archive ships and verifies correctly. It simply cannot execute there.

**Why it matters.** The brief requires a workflow that "has to be green on a
fresh runner, from a clean clone, with no local state and no secrets". With this
artefact and the default runner that is not achievable by any suite, because
nothing under test ever starts.

**How this repository handles it.** `.github/workflows/ci.yml` runs the suite on
a matrix of both architectures rather than picking one:

| Leg | Runner | Mechanism |
|---|---|---|
| `arm64-native` | `ubuntu-24.04-arm` | native; free on public repositories |
| `amd64-qemu` | `ubuntu-latest` | `docker/setup-qemu-action` binfmt emulation |

`fail-fast: false`, so one architecture failing still reports the other. The
emulated leg is included deliberately rather than as insurance: it is what
anyone on an Intel machine or a stock CI image has to do, and it seemed worth
proving instead of assuming.

The readiness gate also changed for this. `docker compose up -d --wait` was
replaced with `docker compose up -d` plus an explicit 120-second polling loop,
because the compose healthcheck's ~55-second budget is generous natively and not
obviously generous under emulation — and a healthcheck timeout would have been
reported as "compose failed" rather than "the service was slow to start".

**Note on how this was found.** Local runs never hit it: the development machine
is Apple Silicon, so the image is native there. It surfaced only on a real
runner. That is the same failure mode as B7 — *works here, breaks on a clean
machine* — which is exactly what the brief's "we test this on a clean machine"
is written to catch. Worth stating plainly that the exercise's own artefact has
the defect its instructions are designed to expose.

---

## Disclosed coverage gaps

1. **`GET /createdb` has no generated case.** Deliberately forbidden (B2). Global
   setup exercises it on every run, so it is covered in practice but not counted;
   it appears in `operationsUncovered` in the manifest.
2. **`DELETE /users/v1/{username}`'s documented `200` is not covered.** Reaching
   it needs one case to register a victim account and another to delete it — a
   cross-test ordering dependency. A disclosed gap beats a flaky test. The model
   proposed deleting the throwaway account the harness depends on; the validator
   rejected it. `401` and `404` are covered.
3. **S6 is not covered by the generated suite** (see B6).

---

## Where the model was not trusted

`tests/security/internal-note-confidentiality.spec.ts` is hand-written, and the
system prompt forbids the model from producing it (rule 7).

The reasoning: "indistinguishable from one that does not exist" is not a status
code derivable from the contract by pattern-matching. It requires choosing two
requests whose *responses must be compared to each other* — a foreign reference
and a nonexistent one — and asserting they are byte-identical. A generator
optimising for plausible per-endpoint coverage has no reason to construct that
comparison, and a false pass on the one property the exercise is built around is
the worst available outcome. So a human wrote it, asserting what the contract
promises rather than what the service does.

That judgement paid twice. The test comparing the two responses is what
establishes S1 as a leak *and* an enumeration oracle. And when B3 silently broke
the login for two of those tests, the remaining ones still reported the failure.

The second place I stopped deferring to the model is B6: what a response must
look like is written down in the contract, so asking the model to remember to
check it was the wrong division of labour.

---

## Three runs

Command: `./scripts/three-runs.sh`. The container was started once and **not
restarted**; the script prints `docker inspect .State.StartedAt` before the first
run and after the last, and both read `2026-07-30T15:18:17.400024299Z`.

| Run | Tests | Passed | Findings | Harness errors |
|---|---|---|---|---|
| 1 | 37 | 24 | 13 | 0 |
| 2 | 37 | 24 | 13 | 0 |
| 3 | 37 | 24 | 13 | 0 |

Artifacts: `run-artifacts/run-{1,2,3}.{json,summary.txt,state.txt}`.

**Nothing differed.** Not the counts, not which tests failed, not the service's
own state afterwards — `run-1.state.txt` and `run-3.state.txt` are identical.

### Why it is stable, demonstrated rather than asserted

Global setup calls `GET /createdb` once per invocation, so each run starts from
the seed regardless of what the previous one left behind. That is the whole
reason, and it is checkable:

```bash
curl -s localhost:9080/createdb            # start clean
SKIP_RESET=1 npx playwright test           # run A: 24 passed, 13 findings
SKIP_RESET=1 npx playwright test           # run B: 22 passed, 15 findings
```

Two extra failures appear in run B, both state collisions with run A:

| Test | Run A | Run B | Cause |
|---|---|---|---|
| `register-user-200` | `200` | `400` | the username run A registered still exists |
| `add-new-invoice-200` | `200` | `400` | the invoice reference run A created still exists |

Both are **suite** properties, not service bugs: the service is correctly
rejecting a duplicate username and a duplicate invoice reference, exactly as the
contract documents. The suite's create-cases use fixed identifiers, so without a
reset they collide with themselves.

This distinction is the trap in this exercise, so it is worth stating precisely.
A suite like this can be made stable two ways — reset the state, or make every
created identifier unique per run. This one resets. The consequence is that
stability depends on `/createdb` continuing to work: if that endpoint broke,
these runs would start diverging and the cause would *look* like a service bug in
`register` or `invoices`, when it would in fact be a suite that never recovered
its starting point. `SKIP_RESET=1` exists so that distinction can be checked in
one command.

`retries: 0` and `workers: 1` are deliberate: a first-attempt failure is recorded
rather than retried away, and nothing races on the shared database of a
single-process Flask service.

---

## CI

Green means: from a clean clone, with no secrets and no local state, the service
came up and the committed suite ran end to end.

Green does **not** mean every assertion passed — against this service that would
require weakening assertions, which is precisely what should not be done quietly.
The gate is drawn on the same line this report has to hold:

- an **assertion failure** is a finding about the service → published, not fatal
- a **harness error** means the suite could not do its job → fatal

`scripts/check-run.ts` classifies the run and writes the findings into the job
summary. It was verified against a real 13-finding run (exit 0), a run with the
service stopped (exit 1), and an injected harness error of the kind B1 produced
(exit 1).

The current pipeline is green and reports 13 findings.

---

## Attribution

- The contract-coverage cases in `tests/generated/` were proposed by
  `llama-3.3-70b-versatile` via Groq, from the prompts in `agent/prompts/`. Every
  case was validated against the contract before being written;
  `agent/out/manifest.json` and `agent/out/rejected.json` record what was
  proposed, what was rejected and why.
- The renderer, validator, harness, schema checker and CI gate are not model
  output.
- `tests/security/` is hand-written, deliberately.
- This report was written from observed runs, with Claude used throughout for
  implementation and review. Every reproduction command in it was executed.
