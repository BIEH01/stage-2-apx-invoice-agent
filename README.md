# apx-invoice-api testing agent

A contract-driven API test agent for `apx-invoice-api`. An LLM (via Groq) reads
the OpenAPI contract and emits **test intent as structured JSON**; deterministic
code validates that intent against the contract and renders it into an
executable, committed Playwright suite. A separate hand-written suite
establishes the one property that matters most: that an invoice's
`internal_note` is confidential to the account that owns it.

- **What the model does:** propose which checks to run, as data.
- **What our code does:** own the executable form, reject anything the model
  invented, and render the rest into Playwright specs.
- **What a human does:** author the confidentiality property directly (see
  [`tests/security/`](tests/security)).

## The headline finding, up front

**`apx-invoice-api:1.4.0` does not keep `internal_note` confidential.** Any
authenticated account can read any invoice, including its internal note, by
reference — `billing.admin` included. A reference belonging to another account
returns `200` with the full record, where the contract requires it to be
indistinguishable from one that does not exist.

```bash
GLOBEX=$(curl -s -X POST localhost:9080/users/v1/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"globex.ops","password":"GlobexOps!2024"}' | jq -r .auth_token)

# INV-1001 belongs to acme.ops. Expected 404; returns 200 and the note.
curl -s -w '\n%{http_code}\n' localhost:9080/invoices/v1/INV-1001 \
  -H "Authorization: Bearer $GLOBEX"
```

**So the suite is expected to fail, and CI is expected to be green.** Those are
not in tension. The failing assertions are the deliverable; CI going green means
the pipeline stood the service up from a clean clone and ran the suite end to
end. A build only turns red when the suite could not do its job. See
[`scripts/check-run.ts`](scripts/check-run.ts).

Twelve further findings — a `500` on a documented happy path, a required field
missing from a response, `amount` typed as a string, `401`s in the wrong
envelope, an email validator that rejects the contract's own example — are in
[`REPORT.md`](REPORT.md), each marked as a finding about the **service** or
about the **suite**.

---

## Layout

```
agent/                 the generator (TypeScript)
  openapi.ts           parses the contract into an operation catalog, and
                       extracts each response schema with $refs resolved (no LLM)
  generate.ts          per-tag generation, validation, retry, render ← the generator
  generate-offline.ts  renders the same pipeline from a fixture, no API key
  validate.ts          the gate: drops hallucinated endpoints, undocumented
                       statuses, and cases that are contract-valid but unsafe
                       to run
  render.ts            deterministic JSON-case → Playwright spec, and writes
                       contract-schemas.json
  prompts/             the committed system + user prompts
  fixtures/            a valid seed set, and a deliberately-bad set for the
                       validator demo
  out/                 manifest.json + rejected.json from the last generation
tests/
  generated/           the committed, LLM-generated contract suite (project: contract)
                       plus contract-schemas.json, extracted from the contract
  security/            the hand-written confidentiality suite (project: security)
  helpers/             auth, global setup, and the contract-shape checker
scripts/
  check-run.ts         the CI gate: separates findings from harness errors
  three-runs.sh        the three required runs
run-artifacts/         what those three runs produced
apx-invoice-api/       the provided fixture (compose, contract, image tar)
.github/workflows/     CI
```

See the validator reject things for yourself:

```bash
npm run validate:demo
```

It puts `agent/fixtures/cases.hallucinated.json` through the real validator and
prints why each case was dropped. Eight cases in, seven rejected, one accepted
as a control:

| Case | Why it is rejected |
|---|---|
| `hallucinated-endpoint` | the path is not in the contract |
| `undocumented-status` | the contract does not list that status for that operation |
| `unknown-auth-actor` | an actor the harness cannot produce |
| `real-actor-asserting-401` | an authenticated actor asserting 401 on a secured endpoint |
| `missing-path-param` | templated path with no value supplied |
| `mid-run-database-reset` | valid against the contract, wipes the run |
| `mutates-seed-account-password` | valid against the contract, breaks every later login |
| `valid-control-case` | **accepted** — proves the validator is not just refusing everything |

The last two are the point: both are perfectly legal against the contract.
Contract-validity and run-safety are different questions.

---

## Run it

### Prerequisites
- Docker (with the Compose plugin)
- Node.js 20+

### 1. Stand the service up

The service image is committed to this repository, so a plain `git clone` is all
you need — there is nothing to fetch and no registry to pull from.

```bash
cd apx-invoice-api
shasum -a 256 -c SHA256SUMS          # optional: confirm the archive is intact
docker load < apx-invoice-api-1.4.0.tar.gz
docker compose up -d --wait
curl http://localhost:9080/          # { "message": "apx-invoice-api", ... }
cd ..
```

### 2. Install and run the suite

```bash
npm ci
npm test                              # runs both projects; resets the DB first
```

`npm test` reseeds the database once (via `GET /createdb` in global setup) so the
run starts from a known state, then runs the contract and security projects.

Run one project at a time if you like:

```bash
npx playwright test --project=contract
npx playwright test --project=security
npm run test:report                   # open the HTML report
```

---

## Where the committed suite came from

**`tests/generated/` is live model output.** It was produced by
`npm run generate` against `llama-3.3-70b-versatile` via Groq, and every file
carries its provenance in its header:

```
// GENERATED FILE — do not edit by hand.
// Live LLM output from llama-3.3-70b-versatile, validated against the contract.
```

`agent/out/manifest.json` is the record of that run: which model, how many cases
were proposed per contract tag, how many survived validation, how many were
rejected and for what reason, and how many attempts each tag took.
`agent/out/rejected.json` holds the cases that were thrown out.

The generation step ran on a developer machine and needs a Groq key. **CI never
does** — it runs the committed spec files, not the generator, which is what
keeps the pipeline free of model API keys and the runs reproducible.

`npm run generate:offline` also exists. It renders the same pipeline from a
hand-checked fixture (`agent/fixtures/cases.seed.json`) with no API key, and is
useful for exercising the validator and renderer without spending tokens. **It
did not produce the committed suite**; anything it renders is stamped
`Rendered OFFLINE ... NOT live LLM output` in the file header, so the two can
never be confused.

### Regenerating

```bash
cp .env.example .env                  # then edit .env and set GROQ_API_KEY
npm run generate                      # calls Groq, validates, rewrites tests/generated/
```

Any OpenAI-compatible model works; override with `GROQ_MODEL`. See
`.env.example` for the default and for the one tuning knob that matters on a
free tier.

After regenerating, review the diff and `agent/out/manifest.json`, then commit.

---

## Three runs

```bash
./scripts/three-runs.sh
```

This runs the committed suite three times against a service that is **not
restarted** between runs, and saves each run's raw JSON, its
harness-vs-findings classification, and the service's own state afterwards under
`run-artifacts/`.

The script deliberately does **not** reset the database between runs. The
suite's own global setup calls `GET /createdb` once per invocation, and that
reset is part of the suite's design, so it is what the three runs should
exercise. Resetting again from the script would hide the one thing worth
measuring — whether run N inherits anything from run N-1.

To see what that reset is doing, turn it off:

```bash
curl -s localhost:9080/createdb            # start from a known state
SKIP_RESET=1 npx playwright test           # run A
SKIP_RESET=1 npx playwright test           # run B — two extra failures appear
```

The two create-cases collide with themselves on the second run. Both are
**suite** properties, not service bugs: the service is correctly rejecting a
duplicate username and a duplicate invoice reference. The analysis lives in
[`REPORT.md`](REPORT.md).

---

## Design notes

- **Why JSON, not generated TypeScript.** Asking a model for `.spec.ts` invites
  output that looks right and does not run. Instead the model emits a constrained
  case schema (`agent/types.ts`) and our fixed renderer produces the TypeScript.
  The model cannot break the harness because it never writes the harness.
- **Why the schema is in the prompt.** The first live run rejected 27 of 27
  cases: the prompt described some fields in prose and left the rest implied, so
  the model invented its own field names. The exact schema and a worked example
  are now in `agent/prompts/system.txt`.
- **Why we drop instead of repair, but retry once.** A case referencing an
  endpoint not in the contract, or asserting a status the contract does not
  document, is dropped and recorded — repairing it means guessing intent, which
  reintroduces the unreliability the validator exists to remove. But the model
  gets exactly one chance to fix what was dropped: the retry feeds back each
  rejected case with the validator's specific complaint and asks for
  replacements for those alone. Already-accepted cases are kept, not re-rolled.
- **Why contract-validity is not enough.** `GET /createdb` and
  `PUT /users/v1/acme.ops/password` are both perfectly valid against the
  contract and both wreck a run — one wipes the database mid-suite, the other
  rewrites credentials the harness logs in with. The validator answers two
  separate questions: is this valid, and is this safe to run. Credential-mutating
  operations are pointed at a throwaway account global setup registers.
- **Why the renderer asserts response shape.** Across a full generation run, 4
  of 65 proposed cases asserted anything about a response body. What a response
  must look like is not a judgement call — it is written down in the contract —
  so `render.ts` emits `expectContractShape(res, operationId, status)` on every
  case, checked against schemas extracted mechanically from the OpenAPI file.
  Detection went from 5 findings to 13.
- **Why generation is per tag.** A focused slice gets a focused prompt, the
  retry can re-ask about one tag instead of re-rolling everything, and a tag
  that fails costs only that tag rather than the whole run.
- **Where the human draws the line.** The cross-account confidentiality of
  `internal_note` is a security property, not a status code the model can derive
  from the contract. It is authored by hand and asserted to the contract's
  requirement, so a leak shows up as a failing test, not a passing one.
- **Why CI runs on two architectures.** The image the exercise ships is
  arm64-only, so it cannot start on GitHub's default amd64 runner — the
  container is created and exits 255 before any test runs. CI therefore runs the
  suite natively on `ubuntu-24.04-arm` *and* under QEMU emulation on
  `ubuntu-latest`, with `fail-fast: false`. The emulated leg is there because it
  is what anyone on an Intel machine has to do, which seemed worth proving
  rather than assuming. Details in [`REPORT.md`](REPORT.md) §M1.
- **What CI is allowed to be red about.** A failing assertion is a finding about
  the service and is published, not fatal. A harness error means the suite could
  not do its job, and that is fatal. `scripts/check-run.ts` draws the line.
