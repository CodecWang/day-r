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

Every ingestion job carries the server-resolved `libraryId`, not a user or session.
The worker checks the task ID and type in that library before work or cleanup,
then verifies the selected sources and revisions. Automation discovers library
IDs and schedules scans and maintenance independently in each scope. Before
switching databases, finish uploads, drain old jobs and stop old workers.

## Run

Node.js 26 or newer is required for native Temporal support.

Use your existing Redis instance. Configure these variables for **both API and worker**, using your process
manager or workspace-root Nx environment configuration:

For local development, copy [`.env.example`](../../.env.example) to `.env` in
the workspace root on first setup and replace its placeholder values. Nx loads
this file for both `nx serve api` and `nx serve worker`; shell variables take
precedence. The local `.env` file is ignored by Git.

```sh
DATABASE_URL=mysql://USER:PASSWORD@127.0.0.1:3306/DATABASE
REDIS_URL=redis://127.0.0.1:6379
LIBRARY_TIME_ZONE=Asia/Shanghai
APP_DATA_ROOT=/absolute/path/to/.day-r
STORAGE_DIRS='[{"path":"/absolute/path/to/photos"}]'
```

`DATABASE_URL`, `APP_DATA_ROOT` and `STORAGE_DIRS` are required.
Redis URL defaults to the value shown; the queue prefix is fixed to `day-r`. Both processes must
use identical storage paths, including shared container mount targets.
See [deployment storage](../../docs/storage.md).
Use standalone Redis with `maxmemory-policy noeviction`; enable Redis persistence
for durable jobs. Do not commit credentials.

Generate Prisma's client and start the two applications in separate terminals:

```sh
pnpm --filter @day-r/db exec prisma generate --schema prisma/schema.prisma
pnpm exec nx serve worker
pnpm exec nx serve api
```

## Processing behavior

- **Scan:** recursively index supported image extensions under the selected enabled
  sources. Skip ignored directories before enumeration, managed application data
  and symlinks. Scans never move or delete originals. Check the storage allowlist
  and source IDs and revisions before processing. Stale jobs stop without retrying.
  Record each file's source ID, slash-separated relative path, byte size and
  nanosecond mtime. Skip unchanged originals unless deep verification is
  requested. See [background work](../../docs/product-specs/background-work.md)
  and [automation settings](../../docs/storage.md) for scheduling and safeguards.
- **Upload:** stream files to application-data `uploads/<taskId>/<randomId>` in
  the API, then persist originals as `<content-hash>.<format>` directly in the
  explicitly requested `targetDir`. The worker rechecks that this source path is
  inside an enabled source, outside ignored directories and writable.
  Application data never archives originals. User filenames are metadata only
  and never become filesystem paths. Existing destination files are not
  overwritten; retries reuse only a regular file with matching content.
- **Deduplication:** MD5 matches the existing 32-character database hash column.
  Duplicate content within a library reuses a photo, records additional file locations and
  keeps the original photo's dates. MD5 is an indexing key,
  not a security integrity guarantee. Preview directories also separate libraries
  so cleanup cannot remove another library's copy of an identical image.
- **Images:** auto-orient using EXIF, generate `sm` (320) and a 4x3 BlurHash.
  The `preview` job completes AVIF tiers `md` (640), `lg` (1280) and `xl`
  (2560) without enlargement. Decode
  input is limited to 100 million pixels. Animated images use the first frame.
  HEIC/HEIF support depends on the installed Sharp/libvips decoder.
- **Metadata:** original byte length and orientation-corrected pixel dimensions
  are stored on the deduplicated photo, even without EXIF. Shot time, camera
  make/model, ISO, exposure time in seconds,
  aperture f-number and GPS are extracted from
  Sharp's EXIF buffer, avoiding filesystem-reader compatibility issues on newer
  Node versions. Missing EXIF is valid; malformed EXIF is logged and the image
  is imported without a recorded shot time. At first import `Photo.timelineAt`
  uses `Exif.shotTime` when available, otherwise the source file's modification
  time, not its creation time. For uploads this may be the staging file's mtime.
  Interpret camera readings using `OffsetTimeOriginal` first, otherwise
  `LIBRARY_TIME_ZONE` (default `Asia/Shanghai`, the same IANA zone as the API).
  The [local calendar](../../docs/product-specs/time.md) and original offset
  are preserved on duplicates and metadata refresh.
- **Face recognition:** when enabled and not blocked by a model error, completed
  and partially successful scans and uploads schedule a separate `face-recognition`
  task only with outstanding work. The `photo-faces` queue processes photos locally, resuming
  from MySQL after interruptions. Scan wake-ups identify a library; matching,
  model changes and task progress are limited to its face index. Model files
  are shared and retained while another index needs them.
  Only visible copies are eligible. A run with
  no new work completes with zero items. Visibility changes alone do not start work.
  See [People](../../docs/product-specs/people.md) for model installation.
- **Metadata refresh:** the independent `metadata-refresh` job updates indexed
  photos whose EXIF extraction version is outdated or absent. It reuses the
  ingestion extractor without rendering previews, modifying originals or
  changing photo dates, ratings, tags, albums or file indexes. Each original is
  checked against the storage allowlist and indexed content hash; alternate
  eligible paths are tried if a file is unavailable. Unreadable, changed or
  malformed originals retain their previous EXIF/version and are reported as
  failures in task counts and worker logs. A new refresh task can retry them.
  Valid images without EXIF are marked current so repeated updates skip them.
- **Persistence:** each photo, its metadata/file path and requested album
  memberships are committed in one database transaction. Upload associations
  set an album cover only if it is currently empty.
- **Reconciliation:** after successful directory enumeration and processing,
  recheck source identity and revision, update scan timestamps and remove only
  missing eligible `PhotoFile` records inside scanned roots. Losing every eligible
  indexed copy in a source requires `confirmEmpty`. Permission and unexpected I/O
  errors are not mistaken for deletions. Orphan photos outside trash are pruned, never originals.
  Scans preserve shared trash and skip library-excluded hashes. Explicit
  uploads of these hashes report a conflict rather than restoring content.
- The separate [disk deletion](../../docs/product-specs/deletion.md) poller
  reads pending `FileDeletion` rows, not scan jobs. It serializes with
  source/index changes and verifies authorization, paths and content again.
  Failed rows require explicit confirmation before another attempt.

Task counters satisfy `processed = success + failed + skipped`.
For ingestion, `skipped` means content was already indexed, even if an additional
path or album membership was recorded. Metadata refresh counts updated photos
as successes and skips candidates already updated or removed before saving.
Terminal status is `completed`, `partial`, or `failed`;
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

For an offline, read-only comparison of installed profiles, use an authorized
sample with one immediate subdirectory per distinct person and one primary
subject per image (JPEG, PNG, WebP or AVIF). Run from the repository root:

```sh
node apps/worker/scripts/evaluate-faces.ts "$APP_DATA_ROOT" /path/to/sample standard
node apps/worker/scripts/evaluate-faces.ts "$APP_DATA_ROOT" /path/to/sample buffalo_m
```

This requires installed weights, not a database or model download. The script
reports aggregate counts without saving photos, filenames or embeddings.
`detectedPhotos` counts images with any detection, not verified face recall.
All detections participate in grouping. Only the largest box per photo is
scored against the folder label, which can be wrong for group shots.
`primaryGroups` counts distinct groups for those boxes. Pair precision is
same-folder pairs among predicted matches; recall is correctly matched pairs
among same-folder pairs with detections. Undefined ratios are `null`.
Forward and reverse path order expose sensitivity to incremental matching.
The default profile is `standard`. Use `light` for INT8. Buffalo_M weights
are restricted to non-commercial research unless separately licensed.
Elapsed time covers image processing, not model startup, grouping or database I/O.
Use a separate labeled holdout before drawing conclusions about accuracy.

```sh
pnpm exec nx run-many -t build,typecheck,test,lint -p worker,queue,api,dto,db
```

See [ingestion E2E](../api-e2e/README.md#ingestion-e2e) for the real HTTP,
Redis, worker, filesystem and MySQL verification target.
