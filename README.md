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
  openapi.ts           parses the contract into an operation catalog (no LLM)
  generate.ts          calls Groq, validates, renders  ← the real generator
  generate-offline.ts  renders from a seed set, no key  ← keeps a clean clone CI-green
  validate.ts          drops hallucinated endpoints / undocumented statuses
  render.ts            deterministic JSON-case → Playwright spec
  prompts/             the committed system + user prompts
  fixtures/            the offline seed case set
  out/                 manifest.json + rejected.json from the last generation
tests/
  generated/           the committed, LLM-generated contract suite (project: contract)
  security/            the hand-written confidentiality suite (project: security)
  helpers/             auth + createdb global setup
apx-invoice-api/       the provided fixture (compose, contract, image tar)
.github/workflows/     CI
```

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

## Regenerating the suite with the LLM

The suite in `tests/generated/` is committed. It was rendered by
`npm run generate:offline` from a seed case set so that a clean clone is
CI-green with no API key. **To produce the real model output**, add a Groq key
and run the generator:

```bash
cp .env.example .env                  # then edit .env and set GROQ_API_KEY
export $(grep -v '^#' .env | xargs)   # or use direnv / your shell of choice
npm run generate                      # calls Groq, validates, rewrites tests/generated/
```

Default model is `openai/gpt-oss-120b`; override with `GROQ_MODEL`
(`llama-3.3-70b-versatile` is a good fallback). The generation step is the only
thing that ever needs a key — **CI never does**, because CI runs the committed
specs, not the generator.

After regenerating, review the diff and `agent/out/manifest.json` (it records
the model, how many cases were proposed, and how many were rejected and why),
then commit.

---

## Three runs

```bash
./scripts/three-runs.sh
```

This runs the committed suite three times against a service that is **not
restarted** between runs, reseeding the DB before each, and saves each run's
JSON under `run-artifacts/`. The analysis lives in [`REPORT.md`](REPORT.md).

---

## Design notes

- **Why JSON, not generated TypeScript.** Asking a model for `.spec.ts` invites
  output that looks right and does not run. Instead the model emits a constrained
  case schema (`agent/types.ts`) and our fixed renderer produces the TypeScript.
  The model cannot break the harness because it never writes the harness.
- **Why we drop instead of repair.** When the model references an endpoint that
  is not in the contract, or asserts a status the contract does not document for
  that operation, `validate.ts` drops the case and records why. Repairing it
  would mean guessing intent — reintroducing the unreliability we removed.
- **Where the human draws the line.** The cross-account confidentiality of
  `internal_note` is a security property, not a status code the model can derive
  from the contract. It is authored by hand and asserted to the contract's
  requirement, so a leak shows up as a failing test, not a passing one.
