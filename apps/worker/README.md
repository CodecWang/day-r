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
                    -> repository -> @day-r/db DAO -> Prisma / PostgreSQL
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

The Worker caps Sharp's native per-image thread default at two. Override
with `DAYR_SHARP_THREADS` (1–1024) and restart the Worker. This also affects
Sharp preprocessing for AI, not ONNX threads. Concurrent images and codecs
can use additional threads. For a container-wide quota, set
`DAYR_WORKER_CPUS=1.5` in the Compose environment and recreate the Worker
(`docker compose up -d worker`); default `0` means unlimited.

Run `node apps/worker/tools/preview-benchmark.mjs data/dev/photos 8` from the
repository root for a read-only [JPEG comparison](../../docs/architecture/benchmarks/2026-12-21-preview-encoding.md).

Docker includes `dayr-heic`, libheif and its libde265 HEVC decoder. No host
installation or download is required. Native Windows development can use
`dayr-heic.exe` on `PATH` or `DAYR_HEIC_PATH=C:/Tools/dayr-heic.exe` in `.env`.
Use a build of [the helper](tools/dayr-heic.c) linked with HEVC-enabled libheif
and keep its runtime DLLs beside it. Verify with `dayr-heic.exe --check`.
Without it, only HEIC decoding is unavailable.

For local HEIC development on macOS or Linux install
a C compiler, pkg-config and libheif with HEVC support (Debian Trixie:
`gcc libc6-dev pkg-config libheif-dev libheif-plugin-libde265`; macOS:
`brew install pkg-config libheif`). From the repository root run:

```sh
mkdir -p "$HOME/.local/bin"
export DAYR_HEIC_PATH="$HOME/.local/bin/dayr-heic"
cc -O2 apps/worker/tools/dayr-heic.c -o "$DAYR_HEIC_PATH" $(pkg-config --cflags --libs libheif)
"$DAYR_HEIC_PATH" --check
pnpm nx test worker
```

Set `DAYR_HEIC_PATH` to the executable to enable the native test. If the
worker's `PATH` does not include `$HOME/.local/bin`, persist the absolute
executable path in the repository root `.env`. The worker warns at startup if unavailable
but continues processing other formats. Restart and rescan failed files after
installing the decoder.

Use your existing Redis instance. Configure these variables for **both API and worker**, using your process
manager or workspace-root Nx environment configuration:

For local development, copy [`.env.example`](../../.env.example) to `.env` in
the workspace root on first setup and replace its placeholder values. Nx loads
this file for both `nx serve api` and `nx serve worker`; shell variables take
precedence. The local `.env` file is ignored by Git.

```sh
DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/DATABASE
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

## Offline historical media deduplication

**Drain jobs and stop the API, all workers and other writers first.** Keep the
originals and mounts unchanged throughout. Back up PostgreSQL and application
data, apply the media asset schema change and regenerate the Prisma client.
Run one process from the repository root with the worker's `DATABASE_URL`,
`APP_DATA_ROOT` and `STORAGE_DIRS` (including the same absolute mount paths).
PostgreSQL must be available; Redis is not used.

```sh
pnpm media:dedup                        # dry run, first 100 candidates
pnpm media:dedup --limit 250 --after 123 # continue a dry run after Photo.id 123
pnpm media:dedup --apply                # start applying from the beginning
pnpm media:dedup --apply --after 123    # resume using the APPLY summary's after
```

Each invocation visits at most `--limit` (1–1000) active, unlinked photos across
all libraries, in increasing `Photo.id` order. Repeat with the reported `after`
until `done` is true. Dry runs read and hash originals but do not decode, publish,
clean up, or write to the database. A verified candidate may still fail to decode.

The tool checks each library's enabled, non-excluded indexed copies independently,
compares available indexed stamps and the recorded MD5, and computes SHA-256
from the original bytes. It skips trash and reports photos without a safe,
readable, matching copy. Apply rechecks the source, file and photo before
publication. It generates full previews when no verified shared set exists,
retains library-local photos and edits, and never removes original files.
Only recognized legacy previews no longer referenced anywhere are cleaned up.

Review `skipped`, `failed` and `cleanupFailed` (failures exit nonzero). Fix
source issues and restart without `--after` to retry missed photos. Already
linked photos are not processed again. Interruption or failed cleanup can
leave unused previews on disk; rerunning is not a filesystem orphan sweep.

## One-off GPS backfill

After deploying the fixed worker, run **one** of the following from the repository
root, replacing `1` with the target library ID. Repeat for other libraries.

```sh
# Docker Compose, with the updated worker container running
docker compose exec worker node apps/worker/dist/backfill-gps.js 1

# Local, with the worker's database and storage configuration in .env
pnpm exec nx build worker
node --env-file=.env apps/worker/dist/backfill-gps.js 1
```

This command writes directly to PostgreSQL without Redis. It reads and hashes visible,
non-trashed originals, trying alternate indexed copies when necessary. It writes
only `gpsLatitude` and `gpsLongitude` when **both** are missing, creating an EXIF
row if needed. It never renders previews, edits originals, or refreshes other
metadata. Existing or partial coordinates are left alone. Photos without GPS
are skipped but rechecked on reruns, so large libraries can be I/O intensive.
Unreadable or changed originals count as failures if no copy works. Check the
summary and exit status (nonzero on failure); fix source issues and rerun.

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
  the API, then persist originals under sanitized client basenames directly in the
  explicitly requested `targetDir`. The worker rechecks that this source path is
  inside an enabled source, outside ignored directories and writable.
  Application data never archives originals. Exclusive copies never overwrite
  existing paths. Reuse a matching single-link regular file or try a deterministic
  SHA-256 suffix on conflict. See [upload policy and task counts](../../docs/storage.md#api-contract).
- **Deduplication:** MD5 matches the existing 32-character database hash column.
  Duplicate content within a library reuses a photo, records additional file locations and
  keeps the original photo's dates. MD5 is an indexing key,
  not a security integrity guarantee. Identical originals can share verified
  previews across libraries using the SHA-256 asset ID.
- **Images:** auto-orient using EXIF, generate `sm` (320) and a 4x3 BlurHash.
  The `preview` job completes AVIF tiers `md` (640), `lg` (1280) and `xl`
  (2560) without enlargement. For version-zero completion it reuses a valid
  BlurHash and an intact versioned AVIF poster after checking the original
  hash. Missing or corrupt posters are regenerated. Forced rebuilds bypass
  reuse. Decode
  input is limited to 100 million pixels (all frames combined for animation).
  Multi-frame GIF and WebP use the first frame for static tiers. The preview job
  copies small animations into managed storage without transcoding, encodes
  larger ones to WebP, and keeps only static tiers for over-budget inputs.
  See the [media policy](../../docs/product-specs/media.md) for all limits.
  The initial scan or upload publishes only the poster, even for small animations.
  If animation generation fails the existing poster remains usable.
  Sharp reads HEIC metadata. libheif decodes the primary still into a bounded RGBA
  buffer for Sharp and the face engine; the decoder times out after 30 seconds.
- **Metadata:** original byte length and orientation-corrected pixel dimensions
  are stored on the deduplicated photo, even without EXIF. Shot time, camera
  make/model, ISO, exposure time in seconds,
  aperture f-number and GPS are extracted from
  Sharp's EXIF buffer, avoiding filesystem-reader compatibility issues on newer
  Node versions. Missing EXIF is valid. Invalid or incomplete GPS pairs are
  logged and omitted without discarding other valid EXIF fields or failing
  metadata refresh. Otherwise malformed EXIF is logged and the image
  is imported without a recorded shot time. At first import `Photo.timelineAt`
  uses `Exif.shotTime` when available, otherwise the source file's modification
  time, not its creation time. For uploads this may be the staging file's mtime.
  Interpret camera readings using `OffsetTimeOriginal` first, otherwise
  `LIBRARY_TIME_ZONE` (default `Asia/Shanghai`, the same IANA zone as the API).
  For missing original dates, [capture time selection](../../docs/product-specs/time.md)
  checks embedded XMP (up to 1 MiB), JPEG APP11 C2PA JSON metadata (within
  the first 4 MiB), digitization and GPS. Filenames never determine dates. The worker
  does not authenticate manifests or inspect sidecar files.
- **Face recognition:** when enabled and not blocked by a model error, completed
  and partially successful scans and uploads schedule a separate `face-recognition`
  task only with outstanding work. The `photo-faces` queue processes photos locally, resuming
  from PostgreSQL after interruptions. Scan wake-ups identify a library; matching,
  model changes and task progress are limited to its face index. Model files
  are shared and retained while another index needs them.
  Only visible copies are eligible. A run with
  no new work completes with zero items. Visibility changes alone do not start work.
  See [People](../../docs/product-specs/people.md) for model installation.
- **Metadata refresh:** the independent `metadata-refresh` job updates indexed
  photos whose EXIF extraction version is outdated or absent. It reuses the
  ingestion extractor and can fill previously unknown capture times, moving
  affected photos on the timeline. It preserves known capture times, previews,
  originals, ratings, tags, albums and file indexes. Each original is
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
  Scans skip `.dayr-trash` and never restore a trashed photo. Uploads
  can reimport purged photos but cannot restore photos still in trash.
- The separate [file move](../../docs/product-specs/deletion.md) poller
  reads pending `FileDeletion` rows, not scan jobs. It serializes with
  source/index changes and verifies authorization, paths and content again.
  It moves each original into `.dayr-trash` before detaching that file.
  Only the last successful purge move removes the photo and its metadata.
  It never falls back to unlink on a cross-device move. Failed rows require explicit confirmation.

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

```sh
pnpm exec nx run-many -t build,typecheck,test,lint -p worker,queue,api,dto,db
```

See [ingestion E2E](../api-e2e/README.md#ingestion-e2e) for the real HTTP,
Redis, worker, filesystem and PostgreSQL verification target.
