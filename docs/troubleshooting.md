# Local development troubleshooting

Run `pnpm dev:doctor` from the checkout root. It checks the environment
without installing packages, starting services or writing to the database.
Fix the first failed check and run it again. For a deployed instance, use
the [operations guide](https://dayr.codec.wang/en/operations/) instead.

## Setup fails or existing data seems to be missing

- **Commands fail before diagnostics start.** Check `node --version` and
  `pnpm --version` in the same terminal. Compare with [developer setup](../README.md#developer-setup).
  If either executable fails, check which installation your shell resolves
  (`which -a node pnpm` on macOS/Linux, `where.exe node` and `where.exe pnpm` on Windows).
- **Workspace check fails.** The check expects both Nx and the generated
  Prisma Client. After confirming the database and queue below, rerun
  `pnpm dev:setup` to install locked dependencies and regenerate the client.
- **Unexpected database or queue.** Shell variables override the root `.env`.
  Check for overrides before running setup. In managed mode, keep the original
  `.env`: `DAYR_DEV_ID` selects the [Compose volumes](../tools/dev/compose.yaml).
  Replacing it can make a different, empty database appear. Do not delete volumes
  or initialize a database to recover missing data.
- **Managed services unreachable.** Start Docker and inspect
  `docker compose --env-file .env -f tools/dev/compose.yaml ps` from the root.
  Check for port conflicts on `15432` (PostgreSQL) and `16379` (Redis).
  With the correct development environment selected, rerun `pnpm dev:setup`.
- **External services fail checks.** Use addresses reachable from the host
  running Dayℝ. PostgreSQL needs pgvector 0.8+ even without AI search;
  Redis needs `maxmemory-policy noeviction`. Follow the [database instructions](../libs/db/README.md)
  for an existing schema. Regenerating Prisma Client does not migrate tables.

## Web opens but requests fail

With `pnpm dev` running, check `curl http://127.0.0.1:1225/health` (adjust
for `API_PORT`). A successful response confirms only that the API process
answers HTTP, not that PostgreSQL or the worker is available.

- **Connection refused:** check the API startup output and [service ports](../apps/web/README.md#service-ports).
  `PORT` does not replace `WEB_PORT` or `API_PORT`.
- **API responds but Web returns 502:** check the [server-side proxy](../apps/web/README.md#api-connection).
  An explicit `API_ORIGIN` overrides the loopback target. Restart after changing the environment.
- **First sign-in code expired:** confirm the development database, then
  run `pnpm auth:setup`. This is not a password reset for an existing user.

## Uploads finish but previews or search results are missing

Follow the [photo lifecycle](architecture/photo-lifecycle.md) and check
**Settings → Task center** for the first incomplete stage.

1. **No progress:** check the worker terminal. The API and worker must use
   the same development database and Redis queue. A healthy API alone cannot
   process jobs. Check the [queue configuration](../libs/queue/README.md) before retrying.
2. **Only some files fail:** compare the worker error with the [storage paths](storage.md).
   Verify that the worker can read the original and write application data.
   If only HEIC fails, check `DAYR_HEIC_PATH` or `dayr-heic` on `PATH`;
   the optional decoder warning does not block JPEG processing.
3. **Previews work but visual search does not:** check that semantic search
   is enabled for this library and indexing has finished. For download or
   verification errors, check the worker's network access, available space
   and [model files](../apps/worker/tools/README.md#offline-installation).

Retest with one small, non-private JPEG. If reporting a failure, include the
failed stage, relevant versions and redacted error text, not your `.env`,
connection strings, setup codes or photos.
