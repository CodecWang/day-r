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

By default, tests call `http://127.0.0.1:3001`. To test another instance:

```sh
API_E2E_BASE_URL=http://127.0.0.1:3002 pnpm exec nx e2e api-e2e
```

The test runner does not start, stop, or kill existing servers. The Nx E2E target
does not cache results and is separate from the workspace's unit-test runs.
Its implicit dependency on `api` lets Nx affected-project analysis include it
when the API changes.

## Current scope

Only a read-only HTTP health smoke test is included. This verifies server
reachability, not database connectivity or transaction behavior. No database
data is read, written, or removed.

Before adding stateful business E2E tests, provision an isolated test MySQL
database and fixtures. Do not point mutation tests at a development or
production database. Database provisioning and full photo/album/settings E2E
scenarios are intentionally not part of this initial scaffold.

```sh
pnpm exec nx run-many -t typecheck,lint -p api-e2e
```
