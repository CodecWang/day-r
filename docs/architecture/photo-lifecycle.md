# Photo lifecycle

An accepted task, a browsable photo and a visual search result become
available at different times. See the [system overview](overview.md) for
the processes involved. Photo routes below are relative to `/api/v1/photos`.

## 1. Submit a scan or upload

The [ingestion routes](../../apps/api/src/app/routes/ingestion.ts) and
[service](../../apps/api/src/app/services/ingestion.ts) take two paths:

- `POST /scan` resolves the selected enabled sources and validates their
  directories. The worker can also [schedule scans](../../apps/worker/src/automation.ts)
  without an HTTP request.
- `POST /upload` streams multipart files to `APP_DATA_ROOT/uploads/<taskId>`.
  The API validates the destination and album references. The job carries
  staged file identifiers and original names, not image bytes.

The API records a `QueueTask`, enqueues a [typed job](../../libs/queue/src/lib/contracts.ts)
with the library ID and source revisions, then returns `202` with `taskId`
and `jobId`. Enqueue failure marks the task failed. The [web task listener](../../apps/web/src/lib/task-events.ts)
uses `/tasks/events` server-sent events to refresh HTTP snapshots, including
after reconnecting. Check `/tasks/:taskId` for counts and the final outcome.

## 2. Resolve originals and identity

The [processor](../../apps/worker/src/processor.ts) enters the job's library
scope and rechecks source revisions before publishing changes. A stale
source fails the job without retrying against a different configuration.

- A [scan](../../apps/worker/src/scan.ts) discovers files in place. A matching
  source, size and modification timestamp normally avoid rehashing; a deep
  scan checks the bytes too. Reconciliation handles missing paths after
  discovery, with a grace period for automatic scans.
- An upload hashes the staged file and stores the original in the selected
  source. A match in trash blocks the upload. An active match can link the
  file and requested albums without creating a second photo.

[Hashing](../../apps/worker/src/image.ts) yields two identities. Within a
library, `Photo` is unique by content hash (MD5) and can have multiple
`PhotoFile` paths. Across libraries, a SHA-256 `MediaAsset` key lets the
worker [reuse verified previews and metadata](../../apps/worker/src/media-asset.ts)
without sharing photo ownership.

## 3. Publish a poster, then complete previews

For an uncached photo, basic processing extracts metadata, chooses a
timeline date, computes a BlurHash and encodes a small `sm` AVIF poster.
The [repository](../../apps/worker/src/repository.ts) saves photo, EXIF,
thumbnail and file records transactionally. The gallery can show that
photo before the whole task finishes. Individual input errors can leave
a task `partial` with successful photos still available.

Separate `preview` maintenance jobs fill in applicable `md`, `lg` and
`xl` tiers and eligible animations. [Photo responses](../../apps/api/src/app/services/photo-preview.ts)
describe available versions. The [web client](../../apps/web/src/lib/api/photos.ts)
requests `/:photoId/thumbnails?type=…&v=…`; the API checks access and
streams the file or returns `304` on a matching ETag. See the
[private cache decision](decisions/0004-private-preview-cache.md).

## 4. Index and search

Completed scan and upload jobs [wake independent indexers](../../apps/worker/src/main.ts).
Periodic checks also pick up pending work. Neither optional index needs
to finish for ordinary gallery queries.

- The [face scanner](../../apps/worker/src/face-scanner.ts) reads originals
  for new detections and groups faces into people. The [semantic scanner](../../apps/worker/src/semantic-scanner.ts)
  encodes `sm` AVIF posters into model-specific `PhotoEmbedding` rows.
- `GET /api/v1/photos?q=…` uses [metadata filters](../../apps/api/src/app/services/photo-filters.ts)
  for visible filenames, tags, people and places. It needs no text encoder.
- With `mode=semantic`, the API asks the worker to encode the query over
  Redis Pub/Sub. The [ranking service](../../apps/api/src/app/services/semantic.ts)
  compares that vector with eligible embeddings by cosine distance in
  PostgreSQL. With `mode=hybrid`, the [photo service](../../apps/api/src/app/services/photo.ts)
  lists metadata hits first, excludes them from visual matches and keeps
  metadata results if semantic search is unavailable.

For expected behavior, see [background work](../product-specs/background-work.md),
[search](../product-specs/search.md) and [semantic search](../product-specs/semantic-search.md).
