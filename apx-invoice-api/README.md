# apx-invoice-api — test fixture

The service you will be testing. It is an invoicing API: accounts raise invoices
against their own customers, and every invoice carries an `internal_note` that is
confidential to the account that owns it.

You get a running service and a contract. You do not get the source.

## Running it

The image ships as a file in this folder, `apx-invoice-api-1.4.0.tar.gz`. Load it
before the first run — there is no registry to pull from.

```bash
docker load < apx-invoice-api-1.4.0.tar.gz
docker compose up -d --wait
curl http://localhost:9080/
```

`SHA256SUMS` is there if you want to confirm the archive arrived intact:

```bash
shasum -a 256 -c SHA256SUMS
```

Expected:

```json
{ "message": "apx-invoice-api", "help": "...", "version": "1.4.0" }
```

Interactive docs are served at <http://localhost:9080/ui/>.

If `docker compose up` reports that the image cannot be found locally, the load
step was skipped. Run it and try again.

If port 9080 is taken on your machine, change the host side of the mapping in
`docker-compose.yaml`. Nothing else depends on it.

## The contract

`openapi_specs/openapi3.yml` is the contract of record for this service.

## Seed accounts

The database is seeded on first boot.

| Username        | Password            | Admin | Invoices             |
|-----------------|---------------------|-------|----------------------|
| `acme.ops`      | `AcmeOps!2024`      | no    | `INV-1001`, `INV-1002` |
| `globex.ops`    | `GlobexOps!2024`    | no    | `INV-2001`, `INV-2002` |
| `billing.admin` | `BillingAdmin!2024` | yes   | `INV-9001`           |

## Authentication

`POST /users/v1/login` exchanges credentials for a JWT:

```bash
TOKEN=$(curl -s -X POST http://localhost:9080/users/v1/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"acme.ops","password":"AcmeOps!2024"}' | jq -r .auth_token)

curl -s http://localhost:9080/me -H "Authorization: Bearer $TOKEN"
```

Protected endpoints expect `Authorization: Bearer <token>`.

Tokens live for `tokentimetolive` seconds (default 300). `POST /users/v1/refresh`
exchanges a still-valid token for one with a fresh expiry; an already-expired
token cannot be refreshed.

To exercise expiry deterministically, drop the TTL in `docker-compose.yaml` and
recreate the container:

```bash
# tokentimetolive=2
docker compose up -d --force-recreate
```

## Resetting state

`GET /createdb` drops everything and reloads the seed data above.

```bash
curl http://localhost:9080/createdb
```

Call it whenever you need a known starting point — in particular between
repeated runs of the same suite, so that a create from run 1 does not change what
run 2 sees.

## Notes

- Data lives inside the container. `docker compose down` discards it; the next
  `up` starts from the seed again.
- The service is single-process and runs on Flask's development server. Do not
  treat throughput numbers from it as meaningful.
