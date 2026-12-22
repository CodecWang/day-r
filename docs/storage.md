# Deployment storage and content sources

## Storage and library boundaries

| Layer       | Configuration        | Meaning                                                                                                     |
| ----------- | -------------------- | ----------------------------------------------------------------------------------------------------------- |
| Deployment  | `APP_DATA_ROOT`      | Persistent runtime data shared by API and worker, including cache, signing secret and temporary uploads |
| Deployment  | `STORAGE_DIRS`       | JSON array of `{ "path": "/absolute/root" }`; the directory browsing and scanning allowlist                 |
| Application | `/content-sources` | Zero or more absolute content-source paths visible to the API and worker, selected after startup            |
| Application | Library | Logical ownership and membership boundary; each content source belongs to exactly one library |

A library is not a mount or a mandatory folder. With `/photos` allowed,
one library can select `/photos/family` and `/photos/travel`, another
`/photos/private`. A library can also span mounts. Selecting `/photos`
itself reserves the ordinary tree: external sources cannot overlap across libraries,
even when disabled or excluded. Do not remove and re-add a source to move
it between libraries: orphan cleanup can discard indexed metadata.
`APP_DATA_ROOT` stays installation-wide. See [libraries and identity](product-specs/libraries.md).

Every managed library starts with one protected, enabled content source at
`<photo root>/.dayr-private/<safe name>-<short ID>`. The exact path is stored
with the library. Renaming a library does not rename the directory. Ordinary
sources, including a whole photo root, skip the reserved subtree. Do not
create it by hand or reuse a conflicting user directory. An administrator
can instead create a library from one or more existing external directories.

The only writable root is used automatically unless a default was set.
With multiple writable roots, select a default in **Settings → Libraries →
Default storage location for new libraries**. The creation form uses this
default without asking again. If the only configured root is writable and no
default was set, the section shows it as the default automatically.
An explicit choice applies only to new libraries. A missing, read-only or full
default never causes a silent switch to another mount or application data.
On a read-only installation use existing sources, or add a writable photo
root to both services. See the [Chinese user guide](libraries.cn.md).

API and worker must use the same runtime paths and mounts. `path` remains the
identifier for directory browsing, source updates, scans, uploads, authorization
and database records. The browser never reads the NAS filesystem directly.

For display and copying only, a `STORAGE_DIRS` entry can specify an absolute
`displayPath` or `displayPathEnv` (the name of a `DAYR_DISPLAY_*` variable),
not both. Compose passes the host bind source separately so quotes in directory
names do not break JSON. Example: `{"path":"/photos","displayPath":"/volume1/family"}`
shows `/photos/trip/a.jpg` as `/volume1/family/trip/a.jpg`. Windows display
roots such as `D:/Photos` or `//nas/share/Photos` use Windows separators even
when the runtime is Linux. Without a mapping,
paths are unchanged. Display roots must not overlap. Only configure locations
you intend to disclose to users who can already see the corresponding paths.
Changing a display path does not move data or require a rescan.

```text
/volume1/.day-r/         # APP_DATA_ROOT; writable by API and worker
  uploads/<taskId>/      # temporary upload staging, not always safe to discard
  thumbnails/           # generated previews
  models/               # optional face and semantic model files
  maps/                 # installed basemaps and administrative boundaries
/volume1/photos/         # storage root; may be read-only
  .dayr-private/         # permanent managed originals on writable roots
    Travel-a8f32c17/
  school/               # enabled source; can receive uploads if writable
  2025/                 # another source
/volume1/family/         # available storage root; need not be selected
```

**Include hidden `.dayr-private` directories in original photo backups.**
Uploads are staged in `uploads` temporarily, then copied to
the explicitly selected content-source directory. Do not clear staging while
jobs are pending, failed or partial: it may contain files not yet persisted in
the content source. Thumbnails can be regenerated. Back up the content sources;
PostgreSQL and Redis persistence remain separate deployment concerns.
Scanning never writes into or deletes source photos.

Moving a photo to trash also leaves originals alone. For optional
[file moves](product-specs/deletion.md), mount **only** intended
directories read-write on the API and worker. A writable upload destination
may also permit moves. Keep archive and backup mounts read-only.
Use identical absolute paths on API and worker. The API checks parent
directory access for the preview; the worker's permissions at execution
are decisive. Avoid writable shared aliases, overlapping bind mounts or
directories subject to concurrent untrusted changes. Purging without
selecting any files works with read-only sources.

DayR moves selected files into `<source>/.dayr-trash/<UTC date>/<task ID>/<job ID>/`
with their original relative paths. This requires the same filesystem and
write access to the source root and original parent. Scan and directory
selection skip this reserved tree. Enable hidden files in the host file
manager to recover an original: move it back to a regular directory and
rescan. DayR never empties this tree. It still consumes space; only manual
cleanup outside DayR can release it. This is not a backup.

Deleting a library is different from deleting individual photos. Its entire
dedicated folder moves to `<photo root>/.dayr-trash/library-<random>/`,
including unindexed files. External content sources stay in place. DayR
does not provide a library recycle bin or a restore action. Older folders
previously retained in place are not moved retroactively.

## Manual deployment

Set the following for **both API and worker**:

```dotenv
APP_DATA_ROOT=/volume1/.day-r
STORAGE_DIRS='[{"path":"/volume1/photos"},{"path":"/volume1/family"}]'
```

The process account needs read/search permission on sources and write/search
permission on application data. Mount remote SMB/NFS storage on the server
first; these settings are filesystem paths, not network URLs.
Uploading additionally requires write permission on the selected destination.

## Docker Compose mounts

The [bundled Compose stack](../compose.yaml) uses `PHOTOS_DIR` for originals and
`DATA_DIR` (default `./data` beside the Compose file) for `postgres`, `redis` and
`appdata`. Keep these roots disjoint. Use a dedicated local disk for databases,
not an SMB share. The initialization service assigns a root-owned `appdata`
directory to UID/GID 1000 without recursively changing existing files.
PostgreSQL and Redis manage their own directory permissions.

### Moving Compose data

1. Drain jobs, [export PostgreSQL](operations.md#backup-upgrade-and-rollback) and stop
   the entire old stack with `docker compose stop`. Save the old configuration.
   Never copy live PostgreSQL or Redis files.
2. For the same PostgreSQL major version, copy the entire stopped `DATA_DIR`,
   preserving numeric owners, permissions and hidden files. Never reuse an
   unrelated database or its queue. These steps
   move an installation; they do not convert database engines.
3. Set `DATA_DIR` to the new parent directory, keep the original passwords,
   photo paths and database versions, and start with `docker compose up -d --wait`.
   Verify the existing sign-in, albums, previews and queue before retiring the
   old storage. If prompted to create a new administrator, stop and check the
   mounts rather than initializing another account.

### Custom storage example

```dotenv
APP_DATA_ROOT=/var/lib/day-r
STORAGE_DIRS='[{"path":"/storage/photos"},{"path":"/storage/family"}]'
```

Apply this fragment to **both** API and worker services in a deployment Compose
file. It specifies storage only, not a complete one-click stack or image build:

```yaml
environment:
  APP_DATA_ROOT: /var/lib/day-r
  STORAGE_DIRS: '[{"path":"/storage/photos","displayPath":"/volume1/photos"},{"path":"/storage/family","displayPath":"/volume1/family"}]'
volumes:
  - type: bind
    source: /volume1/.day-r
    target: /var/lib/day-r
    bind:
      create_host_path: false
  - type: bind
    source: /volume1/photos
    target: /storage/photos
    read_only: false
    bind:
      create_host_path: false
  - type: bind
    source: /volume1/family
    target: /storage/family
    read_only: true
    bind:
      create_host_path: false
```

Create these host directories beforehand. Each `STORAGE_DIRS.path` must match
the target path visible inside both containers. Mount only intended source
roots, not the entire NAS filesystem. The photos mount above allows uploads;
the family mount is scan-only. Keep mounts read-only where uploads are not
needed.

## API contract

All paths below are relative to `/api/v1`:

Storage roots, the current directory and content sources may include a
response-only `displayPath` alongside `path`. Never submit it in requests.
Photo `fullPath` and paths in duplicate, deletion preview and deletion history
responses are for display only. Deletion requests identify files by ID.

- `GET /storage/resources` is restricted to library owners who are system
  administrators. It reports server-wide file sizes for YuNet, both SFace
  variants and Chinese-CLIP (including its vocabulary), installed tile and
  boundary package bytes, and available space on the map package volume.
  Model sizes count existing regular files, not download estimates or staging
  files; they do not indicate whether a model passed verification. These
  resources are separate from the indexed originals in `GET /storage/summary`.
- `GET /storage/roots` returns
  `{ "roots": [{ "path": "/volume1/photos" }, { "path": "/volume1/family" }] }`.
  Administrators see the deployment roots, never the private-library parent.
  Non-administrator editors and owners see only enabled sources of the current
  library, and can browse and create subdirectories only outside exclusions.
  Their upload picker uses `GET /content-sources`, which also omits disabled
  or unconfigured sources and exclusion names. Viewers cannot create directories
  or change sources, including viewers with administrator privileges.
- `GET /storage/directories?path=%2Fvolume1%2Fphotos` returns immediate child
  directories:
  `{ "path": "/volume1/photos", "parent": null, "directories": [{ "name": "2025", "path": "/volume1/photos/2025" }, { "name": "school", "path": "/volume1/photos/school" }] }`.
  Directories are sorted by name. Only directories
  are listed, not files. At a root `parent` is `null`; elsewhere it stays within
  that root. Roots must be selected through `/storage/roots`, not by browsing `/`.
  For administrators, `sourceInUse` indicates overlap with an external source
  in another library. `sourceConflict` distinguishes an exact match (`exact`),
  a folder within a source (`inside`) and a folder containing a source
  (`contains`) without disclosing another library's path or name.
  `newLibrary=1` also includes the current library.
  Creation and source updates recheck under lock and return `409 SOURCE_IN_USE`
  on conflict, distinct from a stale source revision.
- `PUT /content-sources` with
  `{ "sources": [{"path":"/volume1/photos/school","enabled":true,"exclusions":["temp"]}], "sourceVersions":[] }`
  configures a first source. New directories must be accessible. For edits, send
  the complete desired list with existing IDs and revisions (omit the read-only
  `lastScannedAt`), plus `sourceVersions`
  containing `{id, revision}` for every source from the last read (including
  removed entries). A stale snapshot returns 409; reload before retrying.
  `sources: []` clears external-only sources; `null` is invalid. A managed
  source cannot be removed, disabled or replaced. See [content sources](product-specs/content-sources.md).
  Saved sources must not overlap. The directory picker disables already-added
  directories and children covered by an existing parent, while keeping them
  browsable. Selecting a parent of existing sources requires confirmation and
  replaces only the displayed children in one atomic settings update; unrelated
  sources and indexed photos still covered by the new parent are kept. Original
  files are never deleted. The API rejects
  overlapping submissions rather than silently deleting or merging entries.
  A successful update returns `{ "sources": [...], "cleanupPending": 0 }`.
  Removing a source detaches indexed paths no longer covered by any remaining
  source, removes newly orphaned photos and their database associations, and
  then synchronously reclaims their generated previews. A nonzero
  `cleanupPending` reports file-reclamation failures after the settings/index
  transaction committed; it does not mean the settings were rolled back.
- `GET /content-sources` returns `{ "sources": [...] }` with IDs,
  revisions, paths, enabled flags, relative exclusions and `lastScannedAt`.
- `POST /photos/scan` requires enabled sources, rechecks their availability
  and boundaries, and enqueues configured paths. Workers revalidate them using
  their own allowlist before reading. The worker detects new or changed
  enabled sources automatically. Removing sources removes indexes that have no remaining source.
  Use `{"deep":true}` to verify content even when size and nanosecond mtime match.
  An omitted body or `{}` scans all enabled sources. An optional request
  `{ "photoDirs": ["/volume1/photos/school"] }` scans only those exact configured
  entries. Empty or unconfigured selections are rejected. Unselected offline
  sources do not block individual scans. Jobs recheck current configured
  sources before processing and publishing files; removing a source can make
  its previously queued jobs fail rather than reinsert removed indexes.
- `POST /photos/upload/preflight` checks `{ targetDir, names }` for 1–10
  filenames under the same permissions as upload, without staging files.
  `conflicts` contains zero-based indices whose normalized image filenames
  already exist or repeat an earlier choice. Each input counts at most once.
  This is advisory, not a reservation or a content comparison. It cannot
  predict format corrections, all filesystem aliases or concurrent changes.
- `POST /photos/upload` requires a multipart `targetDir` field containing an
  existing writable absolute path equal to or inside a currently configured
  enabled source outside ignored directories. Being inside a storage root alone is insufficient. The API
  checks this before enqueueing, and the worker rechecks against current settings
  when processing. There is no implicit default directory. Source removal or
  permission changes can cause queued uploads to fail; staging is then retained.
  New uploads retain safe basenames and matching image extensions, including
  case. Path components, unsupported characters and excessive lengths are
  normalized; the decoded format determines the extension if it disagrees.
  Existing originals are not moved. A matching regular file at the same name
  is reused. Otherwise a conflict adds `_` and 8, 16 or 64 hex characters
  of the file's SHA-256 before the extension, never overwriting a file.
  Different names or directories can store additional copies of one photo.
  For uploads, `success` counts new photos, `skipped` reused photo records,
  `failed` failed inputs and `updated` the subset saved under changed names.
  After file selection, the web upload dialog preselects the only configured
  content source or asks the user to choose one if there are multiple. It sends
  only names and `targetDir` for preflight, then file contents on confirmation.
  With no sources configured, it
  links to Content sources settings instead of submitting an upload. The photo
  list and album detail pages also accept image files dropped anywhere in
  the viewport. Dropping a directory is not supported.

## Task history and activity

- `GET /photos/tasks?type=scan&skip=0&take=20` returns
  `{ total, skip, take, tasks }`, newest first with a stable ID tie-breaker.
  `type` is optional (`scan`, `upload`, `preview`, `metadata-refresh` or
  `face-recognition`); `take` is limited to 100.
  Records come from the server database, not the current browser's preferences.
- `GET /photos/tasks/activity?since=<ISO timestamp>` returns active `tasks`,
  terminal `finished` records, and a `completionCursor`. Without `since`, it
  establishes a baseline at the latest completion time (or the current server
  time for an empty history). Subsequent polls pass the cursor and include
  completions at that timestamp, not just later ones, so simultaneous and
  between-poll completions are not missed. Clients deduplicate by task ID and
  update time and do not notify for the initial baseline.
  The web client refreshes library data and history on new completions and
  keeps unread results locally until viewed. Percentages describe processing,
  while status distinguishes success, partial failure, and failure.
- `GET /photos/tasks/:taskId` returns a task regardless of type, or 404 when
  absent. It backs the refreshable `/settings/tasks/{taskId}` detail page.
  Closing the task dialog never cancels work or deletes server history.
  Cancellation/retry execution and detailed per-file logs are not yet available
  through these endpoints.

## Synchronous index and resource cleanup

Scan, upload and metadata jobs snapshot source IDs and revisions. Disabling a
source or changing exclusions invalidates old work without pruning its index.
Index deletion and file reclamation run in the scan/source-removal operation
itself, with no separate cleanup queue.

The worker checks enabled sources on startup, but a restart does not reset
the scan clock. New or revised sources are due immediately. Otherwise the next
scan is due six hours after the last successful reconciliation by default
(`AUTO_SCAN_ENABLED`, `AUTO_SCAN_INTERVAL_MS=21600000`). An unsuccessful
automatic attempt waits one interval from its latest result before retrying,
even across restarts. Manual scans do not wait for this cooldown. Opt in to recursive
watching with `AUTO_SCAN_WATCH=true` where supported; a quiet window
(`AUTO_SCAN_DEBOUNCE_MS=5000`) coalesces changes into a source-level scan.
The periodic fallback remains active. `AUTOMATION_POLL_MS=5000` controls
scheduler checks, not full file traversal. `AUTO_MAINTENANCE_ENABLED=true`
independently schedules preview and metadata version backfills. Set both
enable flags false for manual-only operation. Deploy all services together;
uploads and maintenance use separate BullMQ lanes from scans.

After a complete, error-free scan, the worker checks indexed paths within only
the scanned roots. Confirmed missing paths are detached. Root identity and
accessibility are checked again before reconciliation; failed traversal,
unavailable roots, or image-processing failures do not trigger missing-file
reconciliation. If every previously indexed file in a source has disappeared,
automatic deletion is refused: an unmounted NAS can leave an accessible empty
directory. Verify the source first, then explicitly submit
`POST /api/v1/photos/scan` with
`{ "photoDirs": ["/volume1/photos/school"], "confirmEmpty": true }` to authorize
that reconciliation. This confirmation never deletes originals.
Automatic scans require two observations at least 15 minutes apart before
detaching missing paths. A loss of at least ten paths representing at least
25% of a source stops automatic reconciliation for manual review.

Reconciliation removes a non-trashed photo only when it has no `PhotoFile`
references left. Trashed photos survive even
complete source removal. For ordinary orphan photos the
transaction clears album covers pointing at the removed photo and deletes the
photo; database cascades remove EXIF, thumbnail metadata, and album membership.
Albums themselves remain. A duplicate with another indexed file/source remains
available. Replacing a file's contents at the same path also checks whether
reassigning that path orphaned the previous content-hash record.
The declared runtime storage root must remain resolvable when removing a source
so canonical indexed paths can be matched safely; a missing child source does
not itself prevent explicit removal. If that root cannot be resolved, settings
and index changes fail rather than guess which paths to detach.

When a parent source replaces a child, paths covered by the parent are retained,
not deleted and reimported. Removing a source is different from an unavailable
source: removal is an explicit index-removal request, whereas an I/O failure
does not authorize deletion. Re-adding a source later does not restore deleted
album memberships or old photo IDs automatically.

The API and ingestion worker use a database-scoped PostgreSQL advisory lock
on a dedicated connection while modifying source/index state or publishing and
reclaiming previews. The lock adds no table or rows; disconnecting releases it.
This intentionally serializes those mutations, but not hashing and AVIF encoding,
but does not lock normal library reads. Source removal and large cleanup
operations can therefore take longer or report the library as busy. Do not mix
old and new API/worker releases, since older writers do not participate in this
coordination.

Files are deleted only after the index transaction commits. Deletion rechecks
thumbnail references while holding the same mutation lock and operates only
inside managed `thumbnails` or an exact completed-upload task directory.
Path traversal and symlink traversal are rejected. Originals, active uploads,
failed/partial uploads that can contain the only copy, and unknown staging
directories are not swept.

Known generated paths are tracked in the creating process. Failed deletions are
logged and retained in that process for the next scan/settings operation to
retry. A scan with successful indexing but failed file cleanup reports `partial`;
source updates return the remaining count separately. **These retry paths are
not durable across process restarts**, and another process does not inherit
them. There is no full-directory orphan-file sweep; historical files without
database references may require manual recovery using logs.

Current configuration checks prevent writes to a source while it is removed.
There is deliberately no persistent generation token in this version: removing
and re-adding the same source before an old job resumes is not isolated from
that old job. Stronger source-generation isolation and restart-safe file retry
remain deferred.

A source may equal a root or be any existing readable descendant.
`/volume1/photos-other` is not inside `/volume1/photos`. Traversal outside a root,
directory symlinks below roots, and application data directories are rejected.
Browsing omits symlinks, application data and reserved directories. The only
`.dayr-private` exception is access inside the current library's exact managed
source. It cannot be picked as a new source. Filesystem failures are
not represented as an empty directory.

Bad paths/types return 400, missing directories 404, and permission-denied
directories 503 (`STORAGE_UNAVAILABLE`, logged). Unexpected I/O errors return a
logged generic 500. Unavailable directories are not automatically removed from
settings or treated as deleted photos. Root listing does not probe mount health.

Deployment paths must be absolute. Storage roots must not overlap one another
or be inside application data. Application data may be nested under a source
root, but remains excluded from browsing and scanning.
Deployment configuration is not editable through settings; changing mounts or
roots requires restarting both backend processes.

Deployment-wide directory browsing and source configuration require an
authenticated system administrator with library membership. Keep the API private. Protect
`APP_DATA_ROOT/auth.secret` (the default generated cookie signing key) from
other users and do not expose application data as a content source.

## Shared media assets

For a new original the worker computes the library lookup key and an
installation-wide SHA-256 digest in the same read. `MediaAsset` stores only
content-derived facts: byte size, oriented dimensions, BlurHash, embedded
capture data and basic EXIF. File modification times and fallback timelines
come from the current original. Photos, file paths, metadata overrides,
tags, albums, people, ratings and favorites remain scoped as before.

The worker takes a PostgreSQL advisory lock per digest before consulting the
cache. Encoders for unrelated inputs can run in parallel. Compatible previews
are checked for expected tiers, size and encoded content version. A complete
hit skips encoding; a basic hit may still need larger tiers. Explicit forced
rebuilds bypass reuse. Publishing and releasing the last reference use the
existing library mutation lock. Each photo keeps its own authorized thumbnail
records pointing to `thumbnails/<sha256>/<tier>-<version>.<format>`.
Deleting one photo cannot unlink a file still referenced by any library,
including trash. A database trigger drops the asset on final detachment.
No endpoint accepts a content digest in place of an authorized photo ID.
See [upgrade and backfill](../libs/db/README.md#shared-media-assets).

### AI feature reuse decision

Keep both indexes library-local for now. Semantic image vectors are the
best future candidate: key an opt-in cache by asset, exact model weights,
preprocessing and normalization version. Require local feature enablement
and enforce library visibility **before** ranking. Clearing the last opted-in
index must release cached vectors independently of preview references.
Measure duplicate rates and inference time first. Face detection boxes and
embeddings carry additional privacy and consent risks; do not share them,
face identities, clusters, names, manual merges or failure records. A shared
preview must never enable or repopulate a cleared AI index.

## Photo previews and rescan rollout

Newly imported or rescanned photos use AVIF previews with long-edge ceilings of
320 (`sm`), 640 (`md`), 1280 (`lg`), and 2560 (`xl`) pixels. Aspect ratio is
preserved and small sources are not enlarged. Duplicate output sizes are stored
once: a 180 px source has one 180 px `sm` preview, while a 900 px source has
320/640/900 px previews. All non-terminal outputs use AVIF quality 60; the
largest available preview uses quality 65, including for small sources.
Encoding uses effort 2 and 8-bit output. JPEG sources use 4:2:0 at output
long edges of at least 1280 px; all other outputs retain 4:4:4.
See [ADR 0009](./architecture/decisions/0009-preview-cpu.md). This change
does not invalidate existing previews or schedule a library-wide rebuild.
The worker disables Sharp/libvips operation caching because a source path can be
overwritten between scans. Otherwise a long-running process can combine a new
file hash with cached dimensions or decoded pixels from the previous file.
Deleting generated files does not clear that in-memory cache. Restart workers
when deploying this policy, then rebuild affected previews from maintenance.
This does not disable HTTP/browser caching of versioned preview URLs.

Previews are extra storage alongside originals, not replacements for them.
Browsing, including fullscreen, uses only previews. If no candidate meets the
display demand, the largest available preview is used, not an original-file
fallback. Browsers must support AVIF. The preview format does not restrict
original image formats. A fifth 4K tier remains out of scope.

Photo lists and details return `thumbnails`, with each candidate's `type`, byte
`size`, actual `width`/`height`, `format`, and opaque `version`. Album lists return
the same metadata under `cover` (or `null`). No thumbnail filesystem path is
exposed. The frontend measures the image container and uses fit/crop behavior
and DPR to select an existing candidate. A decoded image remains visible until
an upgrade is decoded; shrinking a container does not downgrade a decoded image.
Previews are already encoded by the worker and are not re-encoded by Next.js.

`GET /api/v1/photos/:photoId/thumbnails?type=sm&v=<version>` streams the selected
stored preview with its actual MIME type. `type` accepts `sm`, `md`, `lg`, `xl`
and `an`; omission retains the legacy `md` default, which may not exist for a small
source. Clients must use advertised candidates rather than assume four files
exist. Missing candidates return 404, never an original or an invented tier.
The optional `v` is a 16-character lowercase hexadecimal cache key from metadata,
not a historical-resource selector; the endpoint resolves the current stored
candidate. Content-versioned filenames change the cache key when the
encoded representation changes, without overwriting the old preview bytes.

The four static tiers remain AVIF. Multi-frame GIF and WebP originals may also
get one `animation` candidate (`an`, `image/gif` or `image/webp`) separate from
`thumbnails`. Small animations are copied byte for byte, including metadata,
under the private preview root. See [media limits](product-specs/media.md)
and [HEIC setup](../apps/worker/README.md#run). The worker checks the decoded format
and frame count, not just the extension. Automatic preview maintenance revisits
version 1 `.gif` and `.webp` files and version 2 animations once, leaving
unrelated static previews alone. Policy-limited photos keep their static tiers.
No reimport or schema migration is required for animation support. If automatic
maintenance is disabled or a file is mislabeled, rebuild previews manually.

If an older library contains other
preview formats, run **Settings > Tasks > Advanced maintenance > Rebuild
previews** with the originals mounted. Until rebuilt, those tiers are unavailable.
Do not delete originals or clear the index. Apply the
[schema upgrade](../libs/db/README.md) before deploying. New imports first
publish `sm`. A separate maintenance job fills outdated versions (including
pre-upgrade photos) and prioritizes pending photos opened in detail. Normal
scans also flag missing or size-mismatched preview files for regeneration.

During preview generation the worker writes all new files before transactionally replacing
the photo's preview records. Only after the database update succeeds does it
remove replaced files referenced by the previous records. Cleanup errors are
logged and make the operation partial; they do not undo a successful
replacement. Unchanged originals do not need to be decoded during scans.
Originals, photo IDs, album memberships, and cover IDs are kept.
Keep the API, worker, and web application on the same release for the new
candidate metadata contract; older API responses without candidate metadata are
not the legacy-asset compatibility mechanism.

### Preview HTTP caching

Use the `type` and `version` advertised together by the API. All previews
now require session and visibility checks even for matching versions.
The API sends `private, no-cache` and honors `If-None-Match` with a 304
after authorization. The same policy applies to offline map tiles. The API
defaults to `private, no-store`, including errors, trash previews, shares and
downloads. Only resources that explicitly opt in to revalidation may be
reused by the browser. Never enable shared caching. Clear browser data on
shared devices when upgrading: previously fresh responses from Phase 1
may still be cached for up to 24 hours.

For rationale and measurements, see
[ADR 0001](./architecture/decisions/0001-use-avif-for-photo-previews.md),
[ADR 0002](./architecture/decisions/0002-use-four-photo-preview-size-tiers.md), and
the [compression benchmark](./architecture/benchmarks/2026-12-11-photo-preview-compression.md).

## Migration from MEDIA_ROOT

`MEDIA_ROOT` is replaced, not silently used as a fallback. Set `APP_DATA_ROOT`
to the previous `MEDIA_ROOT` value; no data needs moving. For containers, this
is the in-container application data path.

Declare all intended source roots explicitly using the absolute paths visible
to both API and worker. `APP_DATA_ROOT` must also use the path visible inside
the container. Changing source paths still requires a separate data migration
to keep existing `PhotoFile` records consistent; this change does not silently
rewrite database records.
