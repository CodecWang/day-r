# queue

Nx-generated backend library shared by API producers and the worker.

- BullMQ 6 with its explicit node-redis adapter; no global Redis singleton.
- `ingestionJobSchema`: validated scan/upload payloads with bounded uploads,
  absolute scan roots, required host `targetDir`, and server-generated staging IDs.
- `createIngestionQueue`: fail-fast API producer, stable `taskId` job IDs.
- `createIngestionWorker`: sequential consumer with retry-attempt context and
  Redis progress reporting.
- `mediaPaths` / `resolveWithin`: shared storage layout and path containment.
- `storageConfigFromEnv` / `resolveStorageDirectory`: deployment-independent
  host-to-runtime path mapping, directory checks and source allowlist enforcement.
- `resolveUploadDirectory`: require a writable destination within a configured
  content source, not merely within a deployment storage root.

Factories require an error logger and return explicit `ready` / `close` methods.
API and worker must use the same Redis URL, prefix and storage mappings.
Scan jobs carry host paths; workers resolve them against their own allowlist.
The queue is named `photo-ingestion`, prefixed by `day-r` by default.
Jobs have up to three attempts with exponential backoff; completed/failed jobs have
bounded Redis retention. MySQL task records remain available after Redis
job retention expires.

See [worker documentation](../../apps/worker/README.md) for storage, deployment,
failure recovery, and lifecycle behavior.

## Building

Run `nx build queue` to build the library.

## Running unit tests

Run `nx test queue` to execute the unit tests via [Vitest](https://vitest.dev/).
