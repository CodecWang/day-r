# queue

Nx-generated backend library shared by API producers and the worker.

- BullMQ 6 with its explicit node-redis adapter; no global Redis singleton.
- `ingestionJobSchema`: validated scan, upload, preview and metadata jobs with bounded uploads,
  absolute scan roots, required host `targetDir`, and server-generated staging IDs.
  Every payload requires a positive integer `libraryId` from the server's resolved
  scope, never a browser session. Jobs without it are rejected, not defaulted.
- `createFaceWorker`: the periodic discovery tick only lists active index IDs;
  each scan wake-up carries and deduplicates by its own library ID.
- `createIngestionQueue`: fail-fast API producer, stable `taskId` job IDs.
- `createIngestionWorker`: sequential consumer with retry-attempt context and
  Redis progress reporting.
- `getAppDataPaths` / `resolveWithin`: `APP_DATA_ROOT` layout (upload staging and
  thumbnails) and path containment.
- `storageEnvSchema`: shared environment parsing and storage validation,
  composed into each application's configuration schema.
- `resolveStorageDirectory`: direct absolute-path directory checks and source
  allowlist enforcement.
- `resolveUploadDirectory`: require a writable destination within a configured
  content source, not merely within a deployment storage root.

Factories require an error logger and return explicit `ready` / `close` methods.
API and worker must use the same Redis URL and storage paths.
Scan jobs carry configured paths; workers validate them against their own allowlist.
Scans use `photo-ingestion`, uploads use `photo-uploads`, and preview and
metadata jobs use `photo-maintenance`, all with the fixed prefix `day-r`.
The separate workers allow uploads during long scans. Redis Pub/Sub sends
task invalidations to the API; database snapshots remain authoritative.
Separate deployments must use separate Redis instances or logical databases.
If upgrading from a custom prefix, drain that queue before switching both
API and worker; existing jobs are not migrated automatically.
Jobs have up to three attempts with exponential backoff; completed/failed jobs have
bounded Redis retention. PostgreSQL task records remain available after Redis
job retention expires.

See [worker documentation](../../apps/worker/README.md) for storage, deployment,
failure recovery, and lifecycle behavior.

## Building

Run `nx build queue` to build the library.

## Running unit tests

Run `nx test queue` to execute the unit tests via [Vitest](https://vitest.dev/).
