# dto

Shared API request/response contracts, generated with `@nx/js:library` and
implemented with Zod. Import schemas and their inferred TypeScript types from
`@day-r/dto`; the library is usable by both the API and frontend and has no
Prisma or Fastify dependency.

```ts
import { albumCreateBodySchema, type AlbumDto } from '@day-r/dto';

const body = albumCreateBodySchema.parse({ title: 'Travel' });
```

- `common`: URL-safe IDs, bounded pagination, batch results, error responses.
- `photo`: list/group queries, delete bodies, summaries and safe detail DTOs.
- `album`: create/update/cover/membership bodies, summaries and grouped results.
- `content-sources`: typed source lists, versioned replacements and cleanup results.
- `storage`: allowed host-root listings, bounded directory-browsing contracts,
  and browser-safe comparison of normalized absolute paths for source coverage.
  This comparison is not filesystem authorization; the backend still enforces
  real-path and storage-root checks.

Query schemas coerce HTTP pagination strings and supply documented defaults.
Request objects reject unknown fields. Response timestamps are UTC ISO strings,
not `Date` instances. Photo detail `timelineLocal` is a wall clock string
(`YYYY-MM-DDTHH:mm:ss`, no offset), not an instant. `exif.shotOffsetMinutes`
is null when no offset was recorded. See [API documentation](../../apps/api/README.md) for
routes, defaults, grouping semantics, and limits.

## Building

Run `nx build dto` to build the library.

## Running unit tests

Run `nx test dto` to execute the unit tests via [Vitest](https://vitest.dev/).
