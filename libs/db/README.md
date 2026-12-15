# db

This library was generated with [Nx](https://nx.dev).

## Content sources

If the source tables are already deployed, keep them and the existing index.
Stop old API and worker processes, back up any custom key/value data, then
apply [drop-setting.sql](prisma/changes/drop-setting.sql) to remove the obsolete
`Setting` table. This permanently discards its contents. Fresh databases do
not need this step.

Use a fresh database with the current Prisma schema, or apply
[add-content-sources.sql](prisma/changes/add-content-sources.sql) once to a
previous schema with **no indexed files**, before starting the new API and
worker. Back up existing data first. There is no migration of the old JSON
setting, indexed files or queued jobs. Do not run the script on a populated
library. Regenerate the client, start with an empty ingestion queue, configure
sources and manually scan. Use binary collation for source and relative paths
on case-sensitive filesystems.

## Building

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

Before deploying the people feature, back up the database and apply
[`prisma/changes/add-people.sql`](./prisma/changes/add-people.sql) once to existing
databases. Match the character set and collation of `Photo.photoId` before applying.
These tables are required even with recognition disabled. See the
[people spec](../../docs/product-specs/people.md) for offline operation.

Run `nx build db` to build the library.

The [time model](../../docs/product-specs/time.md) requires a fresh schema,
not just empty rows. API and worker sessions use UTC, including database
timestamp defaults. `Photo.timelineLocal` stores calendar fields in DATETIME;
read those fields without converting zones. `Album.createdDay` is the library
calendar date at creation. Deploy both services with the same `LIBRARY_TIME_ZONE`.

Prisma CLI reads `DATABASE_URL` from the shell, then `libs/db/.env`, then
the workspace-root `.env` (first value wins). For a fresh, empty database,
run from the workspace root:

```sh
pnpm --filter @day-r/db exec prisma db push --schema prisma/schema.prisma
```

On a fresh MySQL 8.4 database, apply
[fresh-schema-constraints.sql](prisma/changes/fresh-schema-constraints.sql)
once after `db push` for rating and album date checks and binary comparisons
of normalized tags and source paths. Prisma does not express these in its
schema. CI exercises this same initialization on disposable databases. This
is not an upgrade script for existing installations.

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
`cursor`, `skip`, and `take`, not arbitrary `select` or `include`. Album lists
include photo counts; photo lists return summary fields. Photo lookups include
EXIF, thumbnails, file records, and tags. `listByAlbumId` combines extra filters with
the album restriction rather than allowing them to override it.

Create and manage the Prisma client in the application, then inject it:

```ts
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { createDaos, PrismaClient } from '@day-r/db';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is required');
}
const prisma = new PrismaClient({
  adapter: new PrismaMariaDb(connectionString),
});
const dao = createDaos(prisma);

const albums = await dao.album.list({
  where: { pinned: true },
  orderBy: { createdAt: 'desc' },
  take: 20,
});

const photo = await dao.photo.findByHash('0123456789abcdef0123456789abcdef');

await prisma.$transaction(async (tx) => {
  const transactionDao = createDaos(tx);
  await transactionDao.album.addPhotos('album001', ['photo001']);
  await transactionDao.album.setCover('album001', 'photo001');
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

`clearCoversByPhotoIds` clears matching album covers before photo deletion;
compose it with `photo.deleteByPhotoIds` in a transaction to satisfy the cover
foreign key.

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

Before deploying these fields, back up the database and apply
[`prisma/changes/add-exposure-metadata.sql`](./prisma/changes/add-exposure-metadata.sql)
once using your database administration tool, then regenerate the Prisma client.
Like the attribute change below, this is additive SQL, not a new Prisma Migrate
history. Do not blindly rerun DDL after a failure. Deploy API, worker and web
together; use Settings > Tasks > Advanced maintenance to manually backfill
old photos. Database schema generation alone does not apply this SQL.

## Original file details

Back up the database and apply
[`prisma/changes/add-original-metadata.sql`](./prisma/changes/add-original-metadata.sql)
once before deploying. Regenerate the Prisma client, rebuild `db`, and deploy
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
For a normal nullable column, skip that step. Apply
[`prisma/changes/require-photo-filename.sql`](./prisma/changes/require-photo-filename.sql)
before pushing the new schema. It backfills existing filenames without a
rescan and makes the column required. Regenerate the Prisma client, rebuild
`db`, and restart the API and worker with the updated code.
The API matches literal substrings of filenames and tag names, never directory
names. Album titles are searched separately for suggestions.

## Photo ratings and tags

`Photo.rating` is nullable (unrated) or an integer from 1 to 5. `Tag` stores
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

### Applying the database change

The repository has an introspected schema and no established Prisma migration
baseline. The additive SQL is
[`prisma/changes/add-photo-attributes.sql`](./prisma/changes/add-photo-attributes.sql).
It is deliberately **not** registered as a new Prisma migration history.

1. Back up the database and rehearse on a copy. Confirm MySQL 8.0.16+ or MariaDB
   10.2.1+ so the rating CHECK constraint is enforced.
2. Run `SHOW FULL COLUMNS FROM Photo` and verify the `photoId` character set and
   collation. The script assumes `utf8mb4_unicode_ci`; if yours differs, match
   **only `PhotoTag.photoId`** to the existing column before executing it.
   Keep `Tag.normalizedName` explicitly `utf8mb4_bin` so Unicode-normalized,
   lowercase names use the same uniqueness semantics as the application.
3. Apply the reviewed SQL once with your normal database administration tool.
   It adds `Photo.rating`, its range constraint and compound index, plus `Tag`
   and `PhotoTag`. Existing photos remain unrated and untagged; no backfill or
   original-file changes are needed.
4. Generate the Prisma client with the command above and deploy API and web.
   Schema generation or `db push` alone does not install the CHECK constraint
   or preserve the explicit normalized-name collation.

MySQL DDL is not an all-or-nothing transaction. If execution fails, inspect
which statements completed before continuing; do not blindly rerun the script.
Rolling back application code should retain the added columns/tables and user
data. If adopting Prisma Migrate later, baseline the existing database first,
including these custom constraints and collations.

The opt-in integration test exercises real constraints, idempotent changes,
rollback and cascades. Point it only at a **disposable migrated database**:

```sh
PHOTO_ATTRIBUTES_TEST_DATABASE_URL='mysql://...' \
  pnpm nx run db:test --skipNxCache -- --run test/photo-attributes.integration.spec.ts
```

A future single color label can be another nullable scalar on `Photo`, sharing
the attribute patch/transaction/filter pipeline. It does not require an EAV
table or a metadata-editing system.
