# API

Fastify application generated with `@nx/node:application`.

## Architecture

```text
HTTP request
  -> route + Zod request DTO validation (@day-r/dto)
  -> service (business rules, DTO mapping, transaction composition)
  -> DAO (@day-r/db)
  -> Prisma / MySQL
  -> Zod response DTO validation
  -> HTTP response
```

DTOs are transport contracts, not database access objects. The shared DTO
library has no dependency on Prisma, Fastify, or the database. Routes do not
access Prisma directly.

## Run

From the workspace root:

```sh
pnpm --filter @day-r/db exec prisma generate --schema prisma/schema.prisma
export DATABASE_URL='mysql://USER:PASSWORD@127.0.0.1:3306/DATABASE'
pnpm exec nx serve api
```

`DATABASE_URL` is required. `HOST` defaults to `127.0.0.1`, and `PORT` defaults
to `3001`. Supply environment variables in the shell or your process manager;
the application does not automatically load the database library's `.env`.
The MySQL schema must already exist.

```sh
curl http://127.0.0.1:3001/health
curl 'http://127.0.0.1:3001/api/v1/photos?timeline=month&take=50'
curl -X POST http://127.0.0.1:3001/api/v1/albums \
  -H 'Content-Type: application/json' \
  -d '{"title":"Travel"}'
```

`GET /health` checks HTTP process liveness, not database availability. Database
connections are opened lazily, and are closed on SIGINT/SIGTERM. This initial
application has no authentication; keep it on a trusted local interface until
authentication is implemented.

## Endpoints

All resource endpoints are under `/api/v1`.

| Method | Path                      | Purpose                                             |
| ------ | ------------------------- | --------------------------------------------------- |
| GET    | `/photos`                 | List/group photo summaries                          |
| GET    | `/photos/:photoId`        | Photo metadata, EXIF, thumbnail metadata            |
| DELETE | `/photos`                 | Delete photo database records by `{ photoIds }`     |
| GET    | `/albums`                 | List/group albums with photo counts                 |
| POST   | `/albums`                 | Create an album with `{ title }`; returns 201       |
| DELETE | `/albums`                 | Delete albums by `{ albumIds }`                     |
| GET    | `/albums/:albumId`        | Read an album                                       |
| PUT    | `/albums/:albumId`        | Update `{ title?, pinned? }`; at least one required |
| PUT    | `/albums/:albumId/cover`  | Set/clear cover with `{ photoId: string \| null }`  |
| GET    | `/albums/:albumId/photos` | List/group photos restricted to that album          |
| POST   | `/albums/:albumId/photos` | Add `{ photoIds }` and use the first as cover       |
| DELETE | `/albums/:albumId/photos` | Remove `{ photoIds }` memberships                   |
| GET    | `/settings`               | Read settings as a JSON object                      |
| PUT    | `/settings`               | Atomically upsert the supplied JSON key/value pairs |

Photo queries support:

- `timeline`: `none` (default), `year`, `month`, `day`.
- `orderBy`: `birthTime` (default), `createdAt`.
- `order`: `desc` (default), `asc`.
- `skip`: nonnegative integer, default `0`.
- `take`: integer from `1` to `100`, default `50`.

Album queries support `groupBy=none|year` (default `none`), `skip`, and `take`.
Albums are ordered by creation time descending. Dates in DTOs are UTC ISO
strings; group titles use `Asia/Shanghai`. Grouping happens **after pagination**,
so groups contain only the current page. Ungrouped nonempty results use one
group with `title: ""`; empty results are `[]`.

IDs contain 8 URL-safe characters. ID batches accept 1–1000 entries. Album
titles are trimmed and must contain 1–64 characters. Request objects reject
unknown fields.

Photo and album lists return arrays of `{ title, photos }` or `{ title, albums }`.
Photo details never expose internal numeric IDs, hashes, or filesystem paths.
Batch mutations return `{ count }`.

Settings are a JSON object such as `{ "photoDirs": ["/photos"], "theme": "dark" }`.
Each key contains 1–32 characters; a write accepts 1–100 keys. Unspecified keys
are preserved, and `null` is a stored value, not deletion. Values are JSON-encoded
in the database. Invalid stored JSON is logged and produces 500 rather than
silently returning an inconsistent type.

## Transactions and errors

- Adding album photos skips existing memberships and atomically sets the cover.
- Removing memberships leaves photos intact, and clears a removed cover.
- Deleting photos first clears album cover references in the same transaction.
  Related database rows follow the schema's cascade rules; files on disk are
  not deleted.
- Settings batches are committed atomically.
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

File uploads, directory scanning, task queues, and thumbnail file serving are
intentionally outside this application's current scope.

## Validation

```sh
pnpm exec nx run-many -t build,typecheck,test,lint -p api,dto
pnpm exec nx test db
```

API tests use injected DAO doubles, not a live MySQL database. They also cover
an actual HTTP health request. Runtime query compatibility still requires a
configured database.
