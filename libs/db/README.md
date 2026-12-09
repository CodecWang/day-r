# db

This library was generated with [Nx](https://nx.dev).

## Building

Run `nx build db` to build the library.

Generate the Prisma client before building (no database connection required):

```sh
pnpm --filter @day-r/db exec prisma generate --schema prisma/schema.prisma
pnpm exec nx build db
```

The build includes the generated client in `dist/generated/prisma`; the package
entry point is `dist/src/index.js`.

## DAO

`src/lib/dao` provides factories for Album, AlbumPhoto, Exif, Photo, PhotoFile,
QueueTask, Setting, and Thumbnail, in separate model files. They expose business
operations rather than forwarding the full Prisma CRUD API:

| DAO        | Operations                                                                                                                                           |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Album      | `findByAlbumId`, `list`, `create`, `update`, `setCover`, `setCoverIfEmpty`, `deleteByAlbumIds`, `clearCoversByPhotoIds`, `addPhotos`, `removePhotos` |
| AlbumPhoto | `findByAlbumAndPhotoId`, `addPhotos`, `removePhotos`                                                                                                 |
| Photo      | `findByHash`, `findByPhotoId`, `list`, `listByAlbumId`, `create`, `update`, `deleteByPhotoIds`                                                       |
| Exif       | `findByPhotoId`, `upsertByPhotoId`                                                                                                                   |
| PhotoFile  | `findByPath`, `listByPhotoId`, `addToPhoto`, `upsertByPath`, `listByDirectory`, `deleteByPath`                                                       |
| QueueTask  | `findByTaskId`, `create`, `update`                                                                                                                   |
| Setting    | `list`, `findByKey`, `setValue`                                                                                                                      |
| Thumbnail  | `findByPhotoIdAndType`, `listByPhotoId`, `create`                                                                                                    |

`findBy*` methods return `null` when no record exists; lists return arrays.
`listByDirectory` accepts an absolute prefix ending in the platform's path
separator; callers must preserve directory boundaries. Queue task updates set
`updatedAt` explicitly because the introspected schema has no `@updatedAt`.
Database errors, including writes targeting missing records, propagate to the
caller unchanged. `findByKey` returns `{ key, value } | null`, distinguishing a
missing setting from a stored null value.

Album and photo list methods use fixed projections and accept `where`, `orderBy`,
`cursor`, `skip`, and `take`, not arbitrary `select` or `include`. Album lists
include photo counts; photo lists return summary fields. Photo lookups include
EXIF, thumbnails, and file records. `listByAlbumId` combines extra filters with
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
await dao.setting.setValue('theme', JSON.stringify('dark'));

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
foreign key. The DAO stores setting strings as supplied; the API service handles
JSON encoding and decoding.

## Testing

```sh
pnpm exec vitest run --config libs/db/vitest.config.mts
pnpm exec tsc --project libs/db/tsconfig.spec.json --noEmit
```

DAO unit tests mock Prisma delegates and do not connect to a database.
