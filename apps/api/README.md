# API

Fastify application generated with `@nx/node:application`.

## Architecture

```text
HTTP request
  -> route + Zod request DTO validation (@day-r/dto)
  -> service (business rules, DTO mapping, transaction composition)
  -> DAO (@day-r/db)
  -> Prisma / PostgreSQL
  -> Zod response DTO validation
  -> HTTP response
```

DTOs are transport contracts, not database access objects. The shared DTO
library has no dependency on Prisma, Fastify, or the database. Routes do not
access Prisma directly.

## Run

From the workspace root:

```sh
cp .env.example .env
# Edit .env with your PostgreSQL connection and absolute media directory.
pnpm --filter @day-r/db exec prisma generate --schema prisma/schema.prisma
pnpm exec nx serve api
```

`DATABASE_URL` is required. `HOST` defaults to `127.0.0.1`, and `API_PORT` defaults
to `1225`. Set `API_PORT` to any integer from 1 to 65535 at deployment time.
The generic `PORT` variable is not used by API, keeping it independent of Web's
`WEB_PORT` (default `1224`). Nx automatically loads the workspace-root `.env` for `nx serve`;
shell environment variables take precedence. Copy the template only on first
setup, so you do not overwrite existing configuration. The `.env` file is
ignored by Git. Direct Node execution still requires environment variables
from the shell, a process manager, or Node's `--env-file` option.
The application does not automatically load the database library's `.env`.
The PostgreSQL schema and Redis instance must already exist; set `REDIS_URL` to your
existing Redis connection.
`APP_DATA_ROOT` and `STORAGE_DIRS` are required. Redis is
checked before HTTP startup. Configure and run the [worker](../worker/README.md)
with the same database, Redis URL, and storage paths. The queue prefix is fixed
to `day-r`.
See [deployment storage](../../docs/storage.md) for shared absolute paths,
container mount targets, directory access boundaries and migration.

```sh
curl http://127.0.0.1:1225/health
curl http://127.0.0.1:1225/api/v1/auth/session
```

`GET /health` checks HTTP process liveness, not database availability. Database
connections are opened lazily, and are closed on SIGINT/SIGTERM.

## Authentication

Keep the API internal. Set `BETTER_AUTH_URL` to the public HTTPS Web
origin (defaults to localhost and 127.0.0.1 on `WEB_PORT` in development).
The [local HTTPS launcher](../../docs/dev-https.md) also allows HTTPS on
localhost at the selected LAN origin's port during development.
The API generates `APP_DATA_ROOT/auth.secret` with mode 0600 unless a
private `BETTER_AUTH_SECRET` of at least 32 characters is supplied.
Use a shared stable secret across instances. Rotating it invalidates cookies.

`GET /api/v1/auth/session` reports `setupRequired`, `user` and `expiresAt`.
`POST /api/v1/auth/setup` accepts `{code, username, password}` from the
[first sign-in flow](https://dayr.codec.wang/en/install/#first-sign-in). `POST /api/v1/auth/login`
accepts `{username, password}`. Both set an HTTP-only cookie and return
the session view, never a bearer token. `POST /api/v1/auth/logout` revokes
the session and clears the cookie. No generic Better Auth handler is exposed.

`POST /api/v1/auth/change-username` requires an authenticated member and
`{currentPassword, newUsername}`. The new username follows setup rules and
must differ from the current spelling. A wrong password returns 400
(`INVALID_CURRENT_PASSWORD`), and a name taken ignoring case returns 409.
Success returns the updated session without revoking existing sessions.

`POST /api/v1/auth/change-password` requires an authenticated member and
`{currentPassword, newPassword}`. A wrong current password returns 400
(`INVALID_CURRENT_PASSWORD`); the new password must be different and
12–128 characters long. Success returns 204, expires the browser cookie and
revokes all sessions for that identity. Administrator recovery is available
[only on the server](https://dayr.codec.wang/en/operations/#recovery).

All writes require `X-DayR-Request: 1` and, when present, a matching Origin.
Private endpoints require a current session (401) and a permitted role
(403). Thumbnails revalidate even with a matching version; progress streams
recheck membership at heartbeats.

### Libraries and sharing

The session user includes `userId` and `libraryId`. A signed-in user with
no memberships gets `user: null`, `unassigned` (username) and an expiry.
`X-DayR-Library` is a stale-view check, never an authorization mechanism.
All paths below are relative to `/api/v1`; writes still require `X-DayR-Request: 1`.

- `GET /libraries`, `POST /libraries {name}` and `POST /libraries/switch {libraryId}`
  list, create and switch. Creation and switching select a library for this session.
  Administrators can supply either `root` for a managed library or `paths` for
  existing, disjoint folders. Neither option is available to regular accounts.
- `PATCH /libraries/current {name}` renames. `POST /libraries/leave` removes
  the requesting non-owner. `POST /libraries/transfer {userId}` promotes a member
  and demotes the owner to editor. `GET /libraries/deletion-preview` precedes
  `DELETE /libraries/current {name}`. Deletion is irreversible. The entire
  dedicated folder moves to `.dayr-trash`; external originals stay in place.
  The default library cannot be deleted or transferred.
- Administrators read `GET /storage/locations`, choose the default via
  `PUT /storage/locations {path}`. There is no library recovery endpoint.
- Owners use `GET /libraries/members`, `PATCH /libraries/members/:userId {role}`,
  `DELETE /libraries/members/:userId`, `POST /libraries/invitations {role}` and
  `DELETE /libraries/invitations/:id`. Only `EDITOR` and `VIEWER` can be assigned.
- `POST /auth/invitation {token}` previews an invitation. `POST /auth/join`
  takes `{token}` for a signed-in account or `{token, registration: {username, password}}`
  to create an account and sign in. Never put tokens in request URLs.
- Owners use `GET` or `POST /albums/:albumId/shares` with `{username}` or `{days}`
  on creation, and `DELETE /albums/:albumId/shares/:shareId` to revoke access.
  Recipients use `GET /shared`, `/shared/:shareId` and `/shared/:shareId/:photoId/preview`.
  Public links use `POST /public/shared` and `/public/shared/:photoId/preview`
  with `{token}`. No other photo endpoints accept a share token.

## Endpoints

All resource endpoints are under `/api/v1`.

| Method | Path                                  | Purpose                                                   |
| ------ | ------------------------------------- | --------------------------------------------------------- |
| GET    | `/photos`                             | List/group photo summaries                                |
| GET    | `/map/points`                        | Filtered photo count, [GPS points and optional place names](../../docs/product-specs/places.md) |
| GET    | `/map/source`                         | Active local map metadata or null |
| GET    | `/map/tiles/:sha256/:z/:x/:y`         | Read a tile from the active archive; 204 outside coverage |
| GET    | `/map/packages`                       | Local catalog, installed packages, free bytes and job status (administrator owners) |
| GET    | `/map/packages/progress`              | Current package transfer or null, without resending the catalog (administrator owners) |
| POST   | `/map/packages`                       | Confirm download, cancel, select tiles or remove a package (administrator owners) |
| POST   | `/map/import`                         | Stream a local file as application/octet-stream with package metadata in the query (administrator owners) |
| GET    | `/photos/:photoId`                    | Photo metadata, EXIF, thumbnail metadata                  |
| PATCH  | `/photos/:photoId/attributes`         | Set/clear rating or incrementally edit tags               |
| PATCH  | `/photos/attributes`                  | Atomically edit attributes for `{ photoIds, ...changes }` |
| GET    | `/tags`                               | Search/page library or album-scoped tags and photo counts |
| POST   | `/tags`                               | Create `{ name }`; returns 201                            |
| PATCH  | `/tags/:tagId`                        | Rename with `{ name }`                                    |
| DELETE | `/tags/:tagId`                        | Delete the tag and associations, keeping photos           |
| DELETE | `/photos`                             | Move `{ photoIds }` to shared trash, retaining originals |
| GET    | `/trash/photos`                       | List trashed photos and indexed availability |
| GET    | `/trash/photos/count`                 | Count trashed photos in this library without fetching the list |
| POST   | `/trash/photos/restore`               | Restore `{ photoIds }` with accessible originals |
| POST   | `/trash/photos/deletion-preview`      | Inspect copies for duplicate management by `{ photoIds }` |
| POST   | `/trash/photos/purge-preview`         | Preview all eligible moves for selected `{ photoIds }` |
| POST   | `/trash/photos/purge`                 | Confirm `{ photoIds, snapshot }` for selected photos |
| POST   | `/trash/photos/empty-preview`         | Preview `{}` for the entire trash |
| POST   | `/trash/photos/empty`                 | Confirm `{ snapshot }` for the entire trash |
| POST   | `/photos/delete-copies`               | Move selected redundant copies to source-local `.dayr-trash` |
| GET    | `/storage/summary`                    | Original and extra copy counts and bytes, estimated `movableBytes` (not free space) |
| GET    | `/storage/duplicates`                 | Administrator owners: duplicate groups across sources with deletion previews (`skip`, `take`) |
| GET    | `/deletions`                          | Read per-copy outcomes grouped by task |
| GET    | `/deletions/:taskId`                  | Read `{ pending, failed }` counts for one operation in the current library |
| POST   | `/deletions/retry`                    | Requeue confirmed failures by `{ taskId, fileIds }` using result row IDs; returns `{ count, taskId }` for the new attempt |
| POST   | `/photos/scan`                        | Scan all sources or an explicit configured subset; returns 202 |
| POST   | `/photos/metadata-refresh`            | Update outdated capture metadata of indexed photos; returns 202 |
| POST   | `/photos/preview`                     | Complete outdated photo previews; returns 202 |
| GET    | `/photos/tasks/events`                | SSE change signals; refresh the activity snapshot |
| GET    | `/photos/tasks?type=face-recognition` | List recognition runs, including completed and cancelled work |
| GET    | `/people/settings`                    | Read model state and cumulative coverage |
| POST   | `/people/settings`                    | Enable or switch a model, retry, disable, clear or uninstall |
| GET    | `/people`                             | List people by group, name or ID |
| GET    | `/people/:personId/faces`             | Page through face crops for a person |
| POST   | `/people/:personId`                   | Rename, choose a cover, merge, move faces, hide or restore |
| GET    | `/photos/scan/:taskId`                | Read scan progress                                        |
| POST   | `/photos/upload/preflight`            | Check destination and batch filename conflicts before upload |
| POST   | `/photos/upload`                      | Stream multipart files and enqueue ingestion; returns 202 |
| GET    | `/photos/upload/:taskId`              | Read upload progress                                      |
| GET    | `/photos/:photoId/thumbnails?type=md&v=<version>` | Stream an AVIF preview or revalidate it with ETag |
| GET, HEAD | `/photos/:photoId/download` | Download the verified original with single byte range support |
| POST | `/downloads` | Prepare `{ photoIds, timestamp, albumId? }` for a [selection download](../../docs/product-specs/downloads.md); local timestamp `YYYYMMDD-HHmmss` |
| GET | `/downloads/:downloadId/file` | Stream a stored ZIP or the only available original. IDs expire in five minutes and are local to one API process. |
| GET    | `/albums`                             | List/group albums with photo counts                       |
| POST   | `/albums`                             | Create with `{ title, startDate?, endDate? }`; returns 201 |
| DELETE | `/albums`                             | Delete albums by `{ albumIds }`                           |
| GET    | `/albums/:albumId`                    | Read an album                                             |
| PUT    | `/albums/:albumId`                    | Update title, dates, pinned or featured (at least one)    |
| GET    | `/albums/:albumId/capture-range`      | Suggest dates from non-null EXIF shot times without saving |
| PUT    | `/albums/:albumId/cover`              | Set/clear cover with `{ photoId: string \| null }`        |
| GET    | `/albums/:albumId/photos`             | List/group photos restricted to that album                |
| POST   | `/albums/:albumId/photos`             | Add `{ photoIds }` and use the first as cover             |
| DELETE | `/albums/:albumId/photos`             | Remove `{ photoIds }` memberships                         |
| GET    | `/content-sources`                    | Read the configured sources and revisions                 |
| PUT    | `/content-sources`                    | Atomically replace the source list                        |
| GET    | `/storage/roots`                      | List deployment-allowed host storage roots                |
| GET    | `/storage/directories?path=...`       | Browse child directories and check parent writability     |
| POST   | `/storage/directories`                | Create one child folder within authorized storage as editor or owner |

Photo queries support:

- `GET /photos/filter-options` and `GET /albums/:albumId/photos/filter-options`
  return `cameras` plus sorted distinct positive `iso`, `exposureTime` and
  `fNumber` arrays from the complete requested scope, independent of active
  filters. Empty arrays mean no known values. The web range sliders map positions
  to these exact values and omit unrestricted bounds.
- `exposureTimeMin` / `exposureTimeMax`: inclusive positive exposure seconds,
  accepting decimals or reciprocal notation such as `1/125`.
- `fNumberMin` / `fNumberMax`: inclusive positive aperture f-numbers, such as `2.8`.
  Both exposure filters also apply to album photos and timeline queries.
  Unknown values do not match a supplied range.
- `timeline`: `none` (default), `year`, `month`, `day`.
- `orderBy`: `timelineAt` (default), `createdAt`.
  `timelineAt` is the recorded or estimated capture time or, if unavailable, the file modification
  time at first import. Sorting, grouping and inclusive `timelineFrom` and
  `timelineTo` filters use the corresponding local calendar fields (`timelineLocal`).
  In details, `exif.captureTimeSource` distinguishes recorded dates (`exif`,
  `xmp`, `c2pa`) from estimates (`digitized`, `gps`). With
  `modified`, `exif.shotTime` stays null. See [time rules](../../docs/product-specs/time.md).
- `timeZone`: browser IANA zone for `createdAt` grouping and month offsets
  (defaults to UTC). It does not reinterpret local capture dates.
- `order`: `desc` (default), `asc`.
- `skip`: nonnegative integer, default `0`.
- `take`: integer from `1` to `100`, default `50`.

Album queries support `groupBy=none|year` (default `none`), `skip`, and `take`.
`scope=featured` restricts both results and total to featured albums before
pagination, most recently featured first by default, independently of pinning.
Albums without a recorded feature time follow in date order.
The server resolves the [signed-in membership](../../docs/product-specs/libraries.md)
on each application request. Ratings and pins belong to that user.

`scope=pinned` limits results and total to the current user's pins, most
recent first. The album picker uses `sort=pinned` to put those pins first
before pagination, followed by unpinned albums in descending creation order.
Pins without timestamps follow timed pins in their previous order.
Otherwise albums sort descending by
start date, falling back to creation time, before pagination. Year grouping
uses the same start or creation date; cross-year albums appear only once.
`startDate` and `endDate` are nullable `YYYY-MM-DD` calendar dates; timestamps
remain UTC ISO strings. Use just a start for a single day. Send both dates
to replace a range, or a null start to clear it. An end requires a start in
the request and cannot precede it. Missing EXIF dates yield null suggestions.
Configure `LIBRARY_TIME_ZONE` identically for API and worker (default
`Asia/Shanghai`). An undated album uses its creation day in this zone.
See [time semantics](../../docs/product-specs/time.md). Grouping happens **after pagination**,
so groups contain only the current page. Ungrouped nonempty results use one
group with `title: ""`; empty results are `[]`.

IDs contain 8 URL-safe characters. ID batches accept 1–1000 entries. Album
titles are trimmed, must contain 1–64 characters and are unique under the
database collation (409 on conflict). Request objects reject
unknown fields.

Photo and album lists return `{ groups, total, skip, take }`. The `groups` array
contains `{ title, photos }` or `{ title, albums }`; `total` counts all matching
records before pagination. Album photo lists use the same response shape, with
`total` restricted to that album. Empty or out-of-range pages retain the total
and return `groups: []`.

For continuous photo browsing or the album picker, send `cursor=start` on the
initial request (including random `skip` jumps). Retain its total and follow
`nextCursor` or `previousCursor` until null. Send the returned token as `cursor`
with the same filters and order. On continuations `skip` is the logical offset
for display; SQL seeks by date and photo ID, and the response omits `total`.
Restart from `start` after changing filters. Ranked text searches use offsets.
The timeline endpoint aggregates month counts on the server.

For offset paging the next offset is `skip + take` only when it is less than `total`. For
page-aligned requests, the current page is `floor(skip / take) + 1`; offsets
remain authoritative because arbitrary nonnegative `skip` values are supported.
An overview can request `take=1` from each list and use `total` without loading
the entire library.
Photo details include `sourceLabel`, the shortest distinguishing folder name,
and the full file path for viewing and copying only when the file is under
an enabled content source. Unmatched labels and paths are null.
Internal numeric IDs, content hash fields and thumbnail paths are not returned.
EXIF details include nullable `exposureTime` (seconds) and `fNumber`.
`POST /photos/preview` and `POST /photos/metadata-refresh` accept `{"force":true}`
for a full rebuild of that derived data. Without it, only outdated data is processed.
`POST /photos/metadata-refresh` accepts no body (or `{}`), requires configured
content sources and queues only a metadata update, not a scan. Track it through
`GET /photos/tasks/:taskId`, activity, or task lists with `type=metadata-refresh`.
Apply the [database change](../../libs/db/README.md#capture-metadata) before deploying.
Batch mutations return `{ count }`.

### Organization attributes

Photo details include `rating: number | null` and `tags: { tagId, name }[]`.
The list/cover summary DTO stays unchanged. Single attribute patches return
`{ photoId, rating, tags }`. For example:

```json
{
  "photoIds": ["photo001", "photo002"],
  "rating": 4,
  "tags": { "operation": "add", "tagIds": ["tag00001"] }
}
```

Omit `photoIds` for the single-photo endpoint. Omitted fields are unchanged;
`rating: null` clears the rating, while 1–5 assigns it. Tags accept `add`,
`remove`, `replace` (all require 1–100 tag IDs), or `{ "operation": "clear" }` (no IDs).
`replace` replaces every target photo's entire tag set in the same transaction;
it validates all references before removing memberships. At least one change is required. Photo batches
accept 1–1000 IDs and deduplicate them. Every referenced photo and tag must
exist; a failure rolls back the batch. `count` means distinct photos processed,
including already-equal values, not database changed rows.

`GET /tags` supports `search`, `skip`, `take`, optional `albumId`, and repeated
`tagIds` (up to 100, used to resolve selected names). Returns
`{ tags: [{ tagId, name, photosCount }], total, skip, take }`. In album scope,
both candidates and counts reflect that album, independent of active photo
filters. Creating, renaming and deleting always affect the entire library.
Names are NFC-normalized, trimmed, 1–64 characters, and unique after lowercase
normalization. A duplicate name returns 409. Deletion does not delete photos.

Library and album photo lists, counts and timelines share these extra filters:

- `favorite=true` matches photos favorited by the signed-in member. `favorite=false`
  matches photos they have not favorited, regardless of other members' choices.
  Omit it for both. The same filter applies to search and map results.
- Repeated `rating=unrated|1|2|3|4|5` values are ORed.
- `scopeTagId` and `scopePersonId` each impose a required detail-page subject,
  independent of editable filters. Repeated `personIds` match any selected person.
- Repeated `tagIds` use `tagMatch=any` (implicit default) or `tagMatch=all`.
  `all` means every selected tag is present, not that the photo has no other tags.
- `untagged=true` matches no tag memberships and cannot combine with `tagIds`.
- Favorite, rating, tag, date and camera predicates are ANDed. An empty selection is
  unrestricted. Tag match mode requires at least one tag.

Attributes are database-only organization data, not metadata overrides or
EXIF/XMP writes. The [database snapshot](../../libs/db/README.md#photo-ratings-and-tags)
includes the required tables.

`GET /content-sources` returns `{ "sources": [...] }`. `PUT /content-sources`
requires the complete nonoverlapping list (up to 100 sources) and a
`sourceVersions` snapshot. A stale snapshot returns 409. Do not send read-only
`lastScannedAt` or arbitrary keys. The response includes the updated sources
and `cleanupPending`. See [storage](../../docs/storage.md) for examples.

## Transactions and errors

- Adding album photos skips existing memberships and atomically sets the cover.
- Removing memberships leaves photos intact, and clears a removed cover.
- Deleting photos first clears album cover references in the same transaction.
  Related database rows follow the schema's cascade rules; files on disk are
  not deleted.
- Source changes and index updates are committed atomically.
- Explicit cover changes follow the database foreign key and do not require
  the photo to be an album member.

Error responses have the shape:

```json
{ "error": { "code": "NOT_FOUND", "message": "Photo not found" } }
```

Invalid requests return 400, missing individual resources return 404, and unique
or foreign-key conflicts return 409. Bulk deletion returns the affected count
even when some IDs do not exist. Unexpected errors and invalid response DTOs
are logged and return a generic 500 without database details.

## Scan and upload

Configure enabled content sources with absolute filesystem paths visible to the
API and worker, inside
`STORAGE_DIRS` before scanning:

```sh
curl -X PUT http://127.0.0.1:1225/api/v1/content-sources \
  -H 'Content-Type: application/json' \
  -d '{"sources":[{"path":"/absolute/path/to/photos","enabled":true,"exclusions":[]}],"sourceVersions":[]}'
curl -X POST http://127.0.0.1:1225/api/v1/photos/scan
curl -X POST http://127.0.0.1:1225/api/v1/photos/upload \
  -F 'files=@/absolute/path/to/image.jpg' \
  -F 'targetDir=/absolute/path/to/photos' \
  -F 'albumIds=["album001"]'
```

With no request body (or `{}`), scanning includes every enabled source except ignored subtrees.
Use `{"deep":true}` to verify original hashes even for unchanged file fingerprints.
To scan a subset, send `{ "photoDirs": ["/absolute/path/to/photos"] }`.
Each entry must exactly match a configured content source; arbitrary subpaths
cannot bypass source selection. Empty subsets and unknown fields return 400.
Only selected directories are checked for availability, so another offline
source does not prevent an individual-source scan.

Repeat `files` for multiple images. A request accepts 1–10 files, each at most
50 MiB, exactly one required `targetDir` field (an absolute source directory path),
and at most one optional `albumIds` field containing a JSON array
(up to 1000 IDs). The API validates album IDs and streams to disk rather than
buffering entire uploads. Image validity is determined asynchronously by the
worker, not by trusting the client-provided MIME type or filename.
The upload destination must already exist, be writable, and be equal to or
inside an enabled source and outside ignored directories. API and worker both enforce
this. There is no default destination; clients omitting `targetDir` receive 400.
Send `{ targetDir, names }` (1–10 filenames) to `/photos/upload/preflight`
for `{ conflicts: [0, ...] }`, the zero-based indices of occupied names and
later batch duplicates. No files are uploaded or reserved. Only staging and
thumbnails live in `APP_DATA_ROOT`; originals retain safe names in the selected
source. The worker rechecks content and adds a hash suffix instead of overwriting.

Accepted jobs return `{ taskId, jobId }`. Poll the matching scan/upload endpoint
for status, total/processed/success/failed/skipped counts and timestamps.
Redis submission failure marks the task failed and returns 503; staged files
are retained because Redis may have accepted an ambiguously failed request.
Invalid multipart submissions are rejected with 400/413 and cleaned up.

Thumbnail queries accept `sm`, `md` (default), `lg` or `xl`. Matching versioned
worker previews are privately cacheable for 24 hours. Unversioned or stale
requests require revalidation. See [preview caching](../../docs/architecture/decisions/0004-private-preview-cache.md).
Missing records/files
return 404. Paths are confined to the thumbnail directory, including real-path
checks; originals and internal paths are not exposed.

Scanning never deletes originals. See [deletion and trash](../../docs/product-specs/deletion.md).
Editors can trash and restore. Owners can purge, empty trash, remove copies
or retry moves for managed originals. External originals additionally require
system administrator privileges. Purge and empty previews return
`count` (photos), `eligible` and `skipped` (files), `orphaned` (photos
without indexed paths), and a `snapshot`. Confirm the same scope; stale or
pending selections return 409. There is no keep-files purge option.
Only duplicate management accepts `{ photoIds, deleteFileIds, sourceVersions }`.
`count` on purge submission counts photos queued or cleared, not completed
moves. Poll `/deletions/:taskId` until `pending` reaches zero, then check
`failed` before reporting success. Only fetch `/deletions` for history;
`deleted` is historical only. Refresh trash after completion. A photo stays in trash
until no indexed paths remain. Restore is blocked during pending moves.

## Validation

```sh
pnpm exec nx run-many -t build,typecheck,test,lint -p api,dto
pnpm exec nx test db
```

API tests use injected DAO doubles, not a live PostgreSQL database. They also cover
an actual HTTP health request. The separate
[ingestion E2E target](../api-e2e/README.md#ingestion-e2e) verifies the real stack.
