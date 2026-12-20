# API E2E

Independent Nx test application scaffolded with `@nx/workspace:npm-package`
and `@nx/vitest:configuration`. Uses Vitest and native `fetch`, without Jest,
Axios, or a browser.

## Run

Start the API in a separate terminal with its required environment configured:

```sh
pnpm exec nx serve api
```

Then run the E2E project:

```sh
pnpm exec nx e2e api-e2e
```

By default, tests use `API_PORT` (default `1225`) on `127.0.0.1`.
To test another instance:

```sh
API_E2E_BASE_URL=http://127.0.0.1:1226 pnpm exec nx e2e api-e2e
```

The test runner does not start, stop, or kill existing servers. The Nx E2E target
does not cache results and is separate from the workspace's unit-test runs.
Its implicit dependency on `api` lets Nx affected-project analysis include it
when the API changes.

## Health smoke test

Only a read-only HTTP health smoke test is included. This verifies server
reachability, not database connectivity or transaction behavior. No database
data is read, written, or removed.

## Ingestion E2E

This separate target starts its own built API and worker processes on an
ephemeral HTTP port, uses the fixed `day-r` Redis prefix and temporary media/source
directories, and stops only the processes it created. It verifies scanning,
uploading, hash deduplication, album associations, thumbnails, invalid images
and stale-path reconciliation against real PostgreSQL and Redis.

Provision dedicated PostgreSQL 17 and Redis instances first. From the workspace
root, import the schema **once into an empty test database**. Use the same
PostgreSQL host, port, user and database as `TEST_DATABASE_URL`:

```sh
export TEST_DATABASE_URL='postgresql://USER:PASSWORD@127.0.0.1:5433/day_r_test_ingestion'
export TEST_REDIS_URL='redis://127.0.0.1:6380'
psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5433 -U USER -d day_r_test_ingestion -f libs/db/prisma/schema.sql
pnpm --filter @day-r/db exec prisma generate
pnpm exec nx run api-e2e:ingestion-e2e
```

The target fails unless both variables are supplied and the PostgreSQL database
name starts with `day_r_test_`. Never point it at development/production data.
Use a clean, dedicated Redis instance or logical database for each run; no
other API, worker, or concurrent test run may share it. The fixed prefix does
not isolate test jobs from other jobs in the same Redis database.
It is not included in the health smoke target or workspace unit-test runs.
Fixtures clean up their own task/photo/album records and temporary files.
The test replaces the content source list in this dedicated database, so do not
share the database with concurrent unrelated test runs. Test infrastructure
containers are managed externally, not by the test target.

```sh
pnpm exec nx run-many -t typecheck,lint -p api-e2e
```
