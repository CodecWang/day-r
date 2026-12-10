# Worker

Nx-generated Node application. BullMQ 6 consumes photo-ingestion jobs using
node-redis 6; Sharp generates images, exifr reads EXIF, and blurhash creates
the preview hash. The Nx plugin stays aligned with the workspace's stable
24.1 release, rather than upgrading the monorepo to a prerelease.

## Architecture

```text
API service -> @day-r/queue -> Redis
                              |
worker -> processor -> image/file helpers
                    -> repository -> @day-r/db DAO -> Prisma / MySQL
```

The queue library owns validated job contracts, explicit connection factories
and shared storage-path rules. The worker owns ingestion logic. No Redis client
or worker is created just by importing a library.

## Run

Use your existing Redis instance. Configure these variables for **both API and worker**, using your process
manager or workspace-root Nx environment configuration:

For local development, copy [`.env.example`](../../.env.example) to `.env` in
the workspace root on first setup and replace its placeholder values. Nx loads
this file for both `nx serve api` and `nx serve worker`; shell variables take
precedence. The local `.env` file is ignored by Git.

```sh
DATABASE_URL=mysql://USER:PASSWORD@127.0.0.1:3306/DATABASE
REDIS_URL=redis://127.0.0.1:6379
QUEUE_PREFIX=day-r
DAY_R_DATA_DIR=/absolute/path/to/.day-r
DAY_R_STORAGE_ROOTS='[{"path":"/absolute/path/to/photos"}]'
```

`DATABASE_URL`, `DAY_R_DATA_DIR` and `DAY_R_STORAGE_ROOTS` are required.
Redis URL and queue prefix default to the values shown. Both processes must
use identical host-to-runtime storage mappings, including shared mounts when
deployed in containers. See [deployment storage](../../docs/storage.md).
Use standalone Redis with `maxmemory-policy noeviction`; enable Redis persistence
for durable jobs. Do not commit credentials.

Generate Prisma's client and start the two applications in separate terminals:

```sh
pnpm --filter @day-r/db exec prisma generate --schema prisma/schema.prisma
pnpm exec nx serve worker
pnpm exec nx serve api
```

## Processing behavior

- **Scan:** recursively index supported image extensions; overlapping roots are
  collapsed and directory/file symlinks are not followed. Originals are never
  moved or deleted. All managed application data is excluded. Scan payloads
  contain host paths, which the worker independently checks against its storage
  allowlist and translates before enumeration.
- **Upload:** stream files to application-data `uploads/<taskId>/<randomId>` in
  the API, then persist originals as `<content-hash>.<format>` directly in the
  explicitly requested `targetDir`. The worker rechecks that this host path is
  inside a current `photoDirs` content source and maps to a writable directory.
  Application data never archives originals. User filenames are metadata only
  and never become filesystem paths. Existing destination files are not
  overwritten; retries reuse only a regular file with matching content.
- **Deduplication:** MD5 matches the existing 32-character database hash column.
  Duplicate content reuses a photo, records additional file locations, repairs
  EXIF/thumbnails and keeps the original photo's dates. MD5 is an indexing key,
  not a security integrity guarantee.
- **Images:** auto-orient using EXIF, generate `sm` (256), `md` (1024) and `lg`
  (2048) WebP bounding boxes without enlargement, and a 4x3 BlurHash. Decode
  input is limited to 100 million pixels. Animated images use the first frame.
  HEIC/HEIF support depends on the installed Sharp/libvips decoder.
- **Metadata:** shot time, camera make/model, ISO and GPS are extracted from
  Sharp's EXIF buffer, avoiding filesystem-reader compatibility issues on newer
  Node versions. Missing EXIF is valid; malformed EXIF is logged and the image
  is imported using filesystem dates.
- **Persistence:** each photo, its metadata/file path and requested album
  memberships are committed in one database transaction. Upload associations
  set an album cover only if it is currently empty.
- **Reconciliation:** after successful directory enumeration and processing,
  remove only missing `PhotoFile` records inside scanned roots. Permission and
  unexpected I/O errors are not mistaken for deleted files. Photos and all
  original files are retained.

Task counters satisfy `processed = success + failed + skipped`.
`skipped` means content was already indexed, even if an additional path or album
membership was recorded. Terminal status is `completed`, `partial`, or `failed`;
invalid image files are counted and logged without hiding partial failures.

Infrastructure errors are thrown back to BullMQ, which retries up to 3 attempts
with exponential backoff. Each attempt resets its counters and safely replays
already-imported content. A durably completed upload is not reprocessed after
staging cleanup. Processing is sequential per worker; unique-key races retry the
photo transaction once. Redis errors are explicitly logged.

Completed uploads remove their task-owned staging directory. Failed or partial
uploads retain it for diagnosis/recovery, including ambiguous enqueue failures.
Filesystem writes cannot be rolled back with SQL: content-addressed artifacts
may remain after a failed transaction and can be reused by a retry. Automatic
orphan/staging garbage collection is not implemented. API/Redis/SQL submission
is not a distributed transaction; use retained task records to investigate
interrupted submissions.

SIGINT/SIGTERM waits for active work, closes Redis connections and disconnects
Prisma. A final BullMQ failure also persists a failed task status.

## Verification

```sh
pnpm exec nx run-many -t build,typecheck,test,lint -p worker,queue,api,dto,db
```

See [ingestion E2E](../api-e2e/README.md#ingestion-e2e) for the real HTTP,
Redis, worker, filesystem and MySQL verification target.
