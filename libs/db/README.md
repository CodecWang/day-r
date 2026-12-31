# db

## Initializing a new database

For existing databases without `Album.featuredAt`, apply
[album-featured-at.sql](prisma/changes/album-featured-at.sql) once before
deploying the updated API. Previously featured albums retain their relative
date order after newly featured albums. Fresh snapshots include the trigger.

[schema.sql](prisma/schema.sql) is the complete initialization snapshot for
an **empty PostgreSQL 17 database**. Run it as the database owner or a role
with CREATE on the public schema. It seeds only the default administrator, library
and OWNER membership, with no login credentials or media. From the workspace root, substitute your
host, port, user and empty database name:

```sh
psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5432 -U USER -d DATABASE -f libs/db/prisma/schema.sql
pnpm --filter @day-r/db exec prisma generate
pnpm nx build db
```

The `psql` client does not read `DATABASE_URL`. Configure the API and worker
to use the same database. Prisma CLI reads `DATABASE_URL` from the shell,
then `libs/db/.env`, then the workspace-root `.env` (first value wins).
Client generation does not connect to PostgreSQL or create tables.

PostgreSQL requires pgvector 0.8+ even if semantic search is disabled.
Compose provisions the extension before switching to the application role.
For an external database, have its administrator run `CREATE EXTENSION IF NOT EXISTS vector`
in the target database before loading the snapshot or restoring a dump.
Do not run `prisma db push` over the snapshot. The database owns image ranking
and uses `halfvec(1024)`; the face engine retains its own `bytea` format.
See [ADR 0008](../../docs/architecture/decisions/0008-native-retrieval.md).

### Keeping the two schemas aligned

Update [schema.prisma](prisma/schema.prisma) for Prisma Client and the SQL
snapshot together. Preserve the CHECK constraints, case-insensitive album title
index, partial HNSW index, extension, transaction and seed rows when regenerating the DDL. Paths and normalized
tag names compare case-sensitively. Do not export business rows or counters.
CI imports the snapshot into disposable databases and uses the following
read-only check from `libs/db` with `DATABASE_URL` pointing at
one of them:

```sh
pnpm exec prisma migrate diff \
  --from-config-datasource --to-schema prisma/schema.prisma --exit-code
```

This compares only structures Prisma understands. PostgreSQL integration
tests cover constraints and expression indexes that Prisma cannot represent.

## Building

Run `pnpm nx build db` to build the library.

The [time model](../../docs/product-specs/time.md) requires a fresh schema,
not just empty rows. API and worker sessions use UTC, including database
timestamp defaults. `Photo.timelineLocal` uses `timestamp without time zone`;
read those fields without converting zones. `Album.createdDay` is the library
calendar date at creation. Deploy both services with the same `LIBRARY_TIME_ZONE`.

Generate the Prisma client before building (no database connection required):

```sh
pnpm --filter @day-r/db exec prisma generate --schema prisma/schema.prisma
pnpm exec nx build db
```

The build includes the generated client in `dist/generated/prisma`; the package
entry point is `dist/src/index.js`.

## DAO

`src/lib/dao` provides factories for Album, AlbumPhoto, Exif, Photo, PhotoFile,
QueueTask, Thumbnail, and Tag, in separate model files. They expose business
operations rather than forwarding the full Prisma CRUD API:

| DAO        | Operations                                                                                                                                           |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Album      | `findByAlbumId`, `list`, `create`, `update`, `setCover`, `setCoverIfEmpty`, `deleteByAlbumIds`, `clearCoversByPhotoIds`, `addPhotos`, `removePhotos` |
| AlbumPhoto | `findByAlbumAndPhotoId`, `addPhotos`, `removePhotos`                                                                                                 |
| Photo      | `findByHash`, `findByPhotoId`, `list`, `listByAlbumId`, `create`, `update`, `deleteByPhotoIds`                                                       |
| Tag        | `list`, `count`, `create`, `update`, `delete`, `lockByTagIds`                                                                                   |
| Exif       | `findByPhotoId`, `upsertByPhotoId`                                                                                                                   |
| PhotoFile  | `findByPath`, `listByPhotoId`, `addToPhoto`, `upsertByPath`, `listByDirectory`, `deleteByPath`                                                       |
| QueueTask  | `findByTaskId`, `create`, `update`                                                                                                                   |
| Thumbnail  | `findByPhotoIdAndType`, `listByPhotoId`, `create`                                                                                                    |

`findBy*` methods return `null` when no record exists; lists return arrays.
`listByDirectory` accepts an absolute prefix ending in the platform's path
separator; callers must preserve directory boundaries. Queue task updates set
`updatedAt` explicitly because the introspected schema has no `@updatedAt`.
Database errors, including writes targeting missing records, propagate to the
caller unchanged.

Album and photo list methods use fixed projections and accept `where`, `orderBy`,
`skip`, and `take`, not arbitrary `select` or `include`. Album lists
include photo counts; photo lists return summary fields. Photo lookups include
EXIF, thumbnails, file records, and tags. `listByAlbumId` combines extra filters with
the album restriction rather than allowing them to override it.

Create and manage the Prisma client in the application, then inject it.
The API runs requests in `withMember` after resolving membership. Workers
use `withLibrary` with the job's library ID and cannot read personal state.
Scoped queries fail outside these contexts; transactions inherit the scope.

```ts
import { createDaos, createPrismaClient, resolveMembership, withMember } from '@day-r/db';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is required');
}
const prisma = createPrismaClient(connectionString);
const dao = createDaos(prisma);

// userId and libraryId come from trusted server-side identity resolution.
await withMember(await resolveMembership(prisma, { userId, libraryId }), async () => {
  const albums = await dao.album.list({
    where: { pinned: true },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });

  await prisma.$transaction(async (tx) => {
    const transactionDao = createDaos(tx);
    await transactionDao.album.addPhotos('album001', ['photo001']);
    await transactionDao.album.setCover('album001', 'photo001');
  });
});

// Disconnect when the application shuts down, not after each request.
await prisma.$disconnect();
```

Individual factories, such as `createAlbumDao(prisma)` or `createPhotoDao(tx)`,
are also exported. DAO factories do not open connections or start transactions.
Use the application's `$transaction` to compose atomic operations across DAOs.
Adding album photos skips existing memberships; removing them deletes only the
memberships, not the photos. `setCover(albumId, null)` clears the cover; setting
a cover follows the schema's foreign-key constraint and does not itself enforce
album membership. IDs, timestamps, and database constraints retain their
schema-defined behavior.

`photo.deleteByPhotoIds` is a low-level hard delete, not the user deletion
workflow. Trash keeps cover references. Purge queues file moves and keeps
the photo until its last indexed copy is gone. Final cleanup clears matching
covers and removes the trashed row in the same transaction.

## Testing

```sh
pnpm exec vitest run --config libs/db/vitest.config.mts
pnpm exec tsc --project libs/db/tsconfig.spec.json --noEmit
```

DAO unit tests mock Prisma delegates and do not connect to a database.

## Multi-user upgrade

For an existing installation without `Session.activeLibraryId`, stop the web,
API and worker, back up the database and run [multi-user.sql](prisma/changes/multi-user.sql)
**once** as the table owner, after any earlier schema changes. For example:

```sh
psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U dayr -d dayr -f libs/db/prisma/changes/multi-user.sql
pnpm --filter @day-r/db exec prisma generate
pnpm nx build db
```

Rebuild and restart the API, worker and web together. Existing sessions retain
the default library. The fresh snapshot already includes these changes.
Back up `.dayr-private` under each photo root as originals, not a cache.
The earlier development-only layout under application data is not migrated.
The upgrade script is for single-library databases only, not for replay over an
intermediate multi-user schema.
For the multi-user integration test, set `MEMBERS_TEST_DATABASE_URL` to a
fresh disposable snapshot ending in `_members_test`. The test claims the
initial account and creates libraries; do not point it at an existing installation.

## Shared media assets

Upgrading an existing multi-user database without `Photo.assetId` requires
[media-assets.sql](prisma/changes/media-assets.sql) once, as the table owner.
First finish any earlier upgrades. Drain jobs, stop the application and back
up the database, originals and application data. Fresh installations use the
snapshot only. Never run the incremental script on a fresh snapshot.

```sh
psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U dayr -d dayr -f libs/db/prisma/changes/media-assets.sql
pnpm --filter @day-r/db exec prisma generate
pnpm nx run-many -p db api worker web -t build
```

The additive migration leaves legacy photos readable with `assetId = NULL`.
Never infer global identity from the old library-local hash alone. Run the
[optional offline backfill](../../apps/worker/README.md#offline-historical-media-deduplication)
before restarting services if historical deduplication is desired. Do not
roll back the schema alone after backfill: older cleanup rules may assume
private previews. Restore matching database and storage backups together.

`release_media_asset` is a PostgreSQL trigger, not represented by Prisma.
Keep it when updating the snapshot. `MEDIA_TEST_DATABASE_URL` must point
to a fresh disposable snapshot named `media_asset_test`.

## Capture metadata

`Exif.exposureTime` stores positive exposure seconds (for example, `0.008`
for `1/125 s`); `Exif.fNumber` stores the positive f-number (`2.8` for `f/2.8`).
Both are nullable. `metadataVersion` defaults to `0` for existing rows; successful
extraction writes `EXIF_METADATA_VERSION`, including when the original has no
EXIF. Increase that constant when adding extraction fields/rules requiring a
backfill. Failed extraction must not advance the version.

Before deploying to an existing PostgreSQL installation without
`Exif.captureTimeSource`, stop the application, back up the database and run
[capture-time-source.sql](prisma/changes/capture-time-source.sql) once as
the table owner. The fresh snapshot already includes it. Generate the client
and restart API, worker and web together. Version 3 metadata maintenance
automatically fills missing dates for eligible photos. Use Settings > Tasks >
Advanced maintenance to trigger a reread manually. Original files are unchanged.

## Original file details

After any schema upgrade, regenerate the Prisma client, rebuild `db`, and deploy
the worker, API and web together. The worker automatically backfills outdated
metadata without regenerating thumbnails.
Version 2 stores original byte length (`Photo.fileSize`) and orientation-corrected
pixel dimensions (`Photo.width`, `Photo.height`) per content hash. They remain
null until extraction succeeds. Names come from `PhotoFile.fileName` (see
below); uploads stored under a hash use that on-disk name.

## Photo search

The API matches literal substrings of filenames and tag names, never directory
names. Album titles are searched separately for suggestions.

## Photo ratings and tags

`PhotoRating` holds an integer from 1 to 5 per user/photo; no row means
unrated. `AlbumPin` similarly records a personal pin by user/album. `Tag` stores
library-wide names and stable 8-character IDs; `PhotoTag` is a many-to-many
relation with a composite primary key. Deleting either endpoint cascades only
the associations. Tags are not settings or EXIF. Rescans must leave these fields
and relationships intact. Removing the photo record removes its organization
data, even if the file is subsequently reimported.

The attribute service locks target photos and validates/locks referenced tags
inside a transaction. Adds skip existing memberships; removals preserve other
tags. Scalar updates and all tag operations explicitly update `Photo.updatedAt`,
not the original file's `modifiedTime`. A tag rename changes the shared name,
not each photo's timestamp. Tag deletion cascades memberships without rewriting
photo timestamps.

### Integration verification

The opt-in integration test exercises real constraints, idempotent changes,
rollback and cascades. Point it only at a **disposable migrated database**:

```sh
PHOTO_ATTRIBUTES_TEST_DATABASE_URL='postgresql://USER:PASSWORD@127.0.0.1:5433/photo_attributes_test' \
  pnpm nx run db:test --skipNxCache -- --run test/photo-attributes.integration.spec.ts
```

A future single color label can be another nullable scalar on `Photo`, sharing
the attribute patch/transaction/filter pipeline. It does not require an EAV
table or a metadata-editing system.
