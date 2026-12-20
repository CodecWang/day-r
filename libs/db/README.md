# db

## Initializing a new database

[schema.sql](prisma/schema.sql) is the complete initialization snapshot for
an **empty MySQL 8.4 database**. It creates the tables in dependency order
with foreign keys enabled. It seeds only the default administrator, library
and OWNER membership, with no login credentials or media. From the workspace root, substitute your
host, port, user and empty database name:

```sh
mysql -h 127.0.0.1 -P 3306 -u USER -p DATABASE < libs/db/prisma/schema.sql
pnpm --filter @day-r/db exec prisma generate
pnpm nx build db
```

The MySQL client does not read `DATABASE_URL`. Configure the API and worker
to use the same database. Prisma CLI reads `DATABASE_URL` from the shell,
then `libs/db/.env`, then the workspace-root `.env` (first value wins).
Client generation does not connect to MySQL or create tables.

Do not run `prisma db push` or replay [incremental changes](prisma/changes)
on top of this snapshot. Do not import it into existing databases. Back up
existing installations. The changes below for older installations predate
[library isolation](../../docs/product-specs/libraries.md); they cannot
upgrade a single-user database to this schema. Use a new database and
reselect sources to rescan originals. This does not recover old metadata.

## Semantic search upgrade

For a current multi-library database without `SemanticIndex` and
`PhotoEmbedding`, back up MySQL, stop the API and worker, then apply
[add-semantic-search.sql](prisma/changes/add-semantic-search.sql) once,
even if search will stay disabled. Do not apply it to the fresh snapshot.

```sh
mysql -h 127.0.0.1 -P 3306 -u USER -p DATABASE < libs/db/prisma/changes/add-semantic-search.sql
```

Regenerate Prisma Client for source deployments. Upgrade API, worker and
web together. [Model installation](../../apps/worker/tools/README.md) is optional.

If you applied the early development version of the semantic schema, check
`SHOW COLUMNS FROM SemanticIndex LIKE 'downloadBytes';` first. Only if the
table exists but the column is missing, run
`ALTER TABLE SemanticIndex ADD COLUMN downloadBytes INT NULL;` instead
of replaying the table creation script.

## Source-local trash upgrade

For an existing `PhotoExclusion` table, back up MySQL and stop the API and
worker. Run [move-first-trash.sql](prisma/changes/move-first-trash.sql)
**once**, skipping the `ADD COLUMN` statement if `FileDeletion.movedPath`
already exists. This drops the obsolete exclusion table. Previously ignored
originals may reappear on the next scan. Old pending disk operations are
stopped rather than replayed.
Keep existing `deleted` history. Regenerate Prisma Client and rebuild API,
worker and web together. Do not run this script on a fresh installation.

## Album pin order upgrade

For an existing library with `AlbumPin` but no `pinnedAt`, back up MySQL,
stop the API and apply [add-album-pin-time.sql](prisma/changes/add-album-pin-time.sql)
once before deploying the updated API. Regenerate Prisma Client and rebuild as
above. Existing pins retain a null timestamp; new pins use database time.
Fresh snapshot installations do not need this upgrade.

## Phase 2 upgrade

For a Phase 1 database with the default administrator and library, stop
the API, back up MySQL and apply [add-auth.sql](prisma/changes/add-auth.sql)
**once**, then regenerate Prisma Client and rebuild as above. It only adds
tables and foreign keys. Do not apply it after a fresh snapshot import.
Run `pnpm auth:setup` at the workspace root to claim the existing account.
The provider ID maps through `AuthUser.appUserId` to the original user;
memberships, ratings and pins are not copied or reset.

The local setup command reads `DATABASE_URL`, not the API or Redis. It
generates 16 random bytes, prints them as 32 hex characters and stores
only the SHA-256 digest and expiry in `AdminSetup`. Web setup consumes the
matching unexpired row and creates the identity and credential atomically.
`pnpm auth:reset` replaces the claimed identity only after confirmation.
`Session` and `Account` cascade from `AuthUser`; the application `User`
and its library data survive. Do not truncate or reimport the schema.

### Keeping the two schemas aligned

Update [schema.prisma](prisma/schema.prisma) for Prisma Client and the SQL
snapshot together. Preserve the rating and album date CHECK constraints
and the binary collations on normalized tag names and source paths. Do not
export business rows, `USE`, `DROP`, or environment-specific table counters.
CI imports the snapshot into disposable databases and uses the following
read-only check from `libs/db` with `DATABASE_URL` pointing at
one of them:

```sh
pnpm exec prisma migrate diff \
  --from-config-datasource --to-schema prisma/schema.prisma --exit-code
```

This compares only structures Prisma understands. The MySQL integration
tests cover constraints and collations that Prisma cannot represent.

## Content sources

If the source tables are already deployed, keep them and the existing index.
Stop old API and worker processes, back up any custom key/value data, then
apply [drop-setting.sql](prisma/changes/drop-setting.sql) to remove the obsolete
`Setting` table. This permanently discards its contents. Fresh databases do
not need this step.

Use the [fresh database snapshot](prisma/schema.sql), or apply
[add-content-sources.sql](prisma/changes/add-content-sources.sql) once to a
previous schema with **no indexed files**, before starting the new API and
worker. Back up existing data first. There is no migration of the old JSON
setting, indexed files or queued jobs. Do not run the script on a populated
library. Regenerate the client, start with an empty ingestion queue, configure
sources and manually scan. Use binary collation for source and relative paths
on case-sensitive filesystems.

## Building

The current snapshot includes `ContentSource.lastScannedRevision` and
`QueueTask.scanTrigger` / `autoScanKey`, with an index on
`(libraryId, autoScanKey, id)`. Existing installations need these nullable
fields and index before running the updated API and worker. Missing trigger
values remain unlabeled. A previously scanned source at its original revision
keeps its deadline; older sources with later revisions and no recorded scan
revision are checked once to avoid missing offline edits.

To show task failure details on an existing installation, back up the database
and apply [add-task-errors.sql](prisma/changes/add-task-errors.sql) once before
regenerating Prisma and deploying API and worker. This is separate from the
incremental ingestion upgrade; fresh schemas include both. Existing task history
has no recorded cause and retains the generic error message.

Before deploying incremental ingestion, stop API and worker, back up the
database, apply [add-ingestion.sql](prisma/changes/add-ingestion.sql) once
to existing installations and regenerate Prisma. Fresh schemas already include
these fields. The first scan verifies existing files without fingerprints;
outdated preview versions are filled by background maintenance.

Before deploying album dates and featured covers, back up the database,
resolve duplicate album titles, and apply
[`prisma/changes/add-album-details.sql`](./prisma/changes/add-album-details.sql)
once to existing installations. The unique index follows the title column's
collation. The script does not delete or rename albums. Regenerate Prisma
and restart the API after migration.

The snapshot includes the people tables, required even with recognition
disabled. For upgrades, match the character set and collation of `Photo.photoId`.
See the
[people spec](../../docs/product-specs/people.md) for offline operation.

Run `nx build db` to build the library.

The [time model](../../docs/product-specs/time.md) requires a fresh schema,
not just empty rows. API and worker sessions use UTC, including database
timestamp defaults. `Photo.timelineLocal` stores calendar fields in DATETIME;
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
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { createDaos, PrismaClient, resolveMembership, withMember } from '@day-r/db';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is required');
}
const prisma = new PrismaClient({
  adapter: new PrismaMariaDb(connectionString),
});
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

## Capture metadata

`Exif.exposureTime` stores positive exposure seconds (for example, `0.008`
for `1/125 s`); `Exif.fNumber` stores the positive f-number (`2.8` for `f/2.8`).
Both are nullable. `metadataVersion` defaults to `0` for existing rows; successful
extraction writes `EXIF_METADATA_VERSION`, including when the original has no
EXIF. Increase that constant when adding extraction fields/rules requiring a
backfill. Failed extraction must not advance the version.

The snapshot includes these fields. For older installations, verify the
columns exist before deploying API, worker and web together. Use Settings >
Tasks > Advanced maintenance to manually backfill old photos.

## Original file details

After any schema upgrade, regenerate the Prisma client, rebuild `db`, and deploy
the worker, API and web together. The worker automatically backfills outdated
metadata without regenerating thumbnails.
Version 2 stores original byte length (`Photo.fileSize`) and orientation-corrected
pixel dimensions (`Photo.width`, `Photo.height`) per content hash. They remain
null until extraction succeeds. Names come from `PhotoFile.fileName` (see
below); uploads stored under a hash use that on-disk name.

## Photo search

The PhotoFile DAO stores the basename on every write. Fresh databases need
only the schema above. For existing databases, stop the worker, back up the
database and check `SHOW CREATE TABLE PhotoFile`. If `fileName` is a virtual
generated column, replace it with a writable column first:
`ALTER TABLE PhotoFile DROP COLUMN fileName, ADD COLUMN fileName VARCHAR(255) NULL;`
For a normal nullable column, skip that step. Backfill existing filenames
from the basename of each stored path before making the column required
as shown in the snapshot. Regenerate the Prisma client, rebuild
`db`, and restart the API and worker with the updated code.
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
PHOTO_ATTRIBUTES_TEST_DATABASE_URL='mysql://...' \
  pnpm nx run db:test --skipNxCache -- --run test/photo-attributes.integration.spec.ts
```

A future single color label can be another nullable scalar on `Photo`, sharing
the attribute patch/transaction/filter pipeline. It does not require an EAV
table or a metadata-editing system.
