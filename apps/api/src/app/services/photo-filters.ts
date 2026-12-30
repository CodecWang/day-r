import { Prisma, userId, visibleFileSql } from '@day-r/db';
import type { PhotoConditions } from '@day-r/dto';

import { literalLike, normalizeTagName } from './search-text.ts';

// These are calendar fields, not UTC instants or 24-hour intervals.
function dateRange(from?: string, to?: string) {
  return {
    ...(from && { gte: new Date(`${from}T00:00:00Z`) }),
    ...(to && { lte: new Date(`${to}T23:59:59Z`) }),
  };
}

// Keep the Prisma projection and the parameterized SQL used for aggregation
// and vector ranking paired at the point where each filter is defined.
export function photoFilter(
  filters: PhotoConditions,
  albumId?: string,
  files?: Prisma.PhotoFileWhereInput,
  locationIds?: string[],
) {
  const and: Prisma.PhotoWhereInput[] = [];
  const predicates: Prisma.Sql[] = [];
  function add(where: Prisma.PhotoWhereInput, sql: Prisma.Sql) {
    and.push(where);
    predicates.push(sql);
  }
  const visible = { hidden: false, Index: { enabled: true } };
  const person = Prisma.sql`SELECT 1 FROM "Face" face
    JOIN "Person" person ON person."personId" = face."personId"
    JOIN "FaceIndex" idx ON idx.id = person."indexId"
    WHERE face."photoId" = p."photoId" AND idx.id = p."libraryId" AND idx.enabled AND NOT person.hidden`;
  const tags = Prisma.sql`SELECT 1 FROM "PhotoTag" pt WHERE pt."photoId" = p."photoId"`;
  if (filters.q) {
    const pattern = `%${literalLike(filters.q)}%`;
    const normalized = normalizeTagName(filters.q);
    add(
      {
        OR: [
          {
            PhotoFile: {
              some: {
                ...files,
                fileName: { contains: literalLike(filters.q), mode: 'insensitive' },
              },
            },
          },
          ...(locationIds?.length ? [{ photoId: { in: locationIds } }] : []),
          {
            Face: {
              some: {
                Person: {
                  ...visible,
                  normalizedName: { contains: literalLike(normalizeTagName(filters.q)) },
                },
              },
            },
          },
          {
            PhotoTag: {
              some: {
                Tag: { normalizedName: { contains: literalLike(normalizeTagName(filters.q)) } },
              },
            },
          },
        ],
      },
      Prisma.sql`(${visibleFileSql(Prisma.sql`f."fileName" ILIKE ${pattern}`)}
      ${locationIds?.length ? Prisma.sql`OR p."photoId" = ANY(${locationIds}::text[])` : Prisma.empty}
      OR EXISTS (${person} AND strpos(person."normalizedName", ${normalized}) > 0)
      OR EXISTS (SELECT 1 FROM "PhotoTag" pt JOIN "Tag" t ON t."tagId" = pt."tagId"
        WHERE pt."photoId" = p."photoId" AND strpos(t."normalizedName", ${normalized}) > 0))`,
    );
  }
  if (filters.scopeTagId)
    add(
      { PhotoTag: { some: { tagId: filters.scopeTagId } } },
      Prisma.sql`EXISTS (${tags} AND pt."tagId"=${filters.scopeTagId})`,
    );
  for (const ids of [
    filters.scopePersonId ? [filters.scopePersonId] : undefined,
    filters.personIds,
  ]) {
    if (!ids?.length) continue;
    const personId = { in: ids };
    add(
      {
        Face: {
          some: {
            Person: {
              ...visible,
              OR: [{ personId }, { Aliases: { some: { personId } } }],
            },
          },
        },
      },
      Prisma.sql`EXISTS (${person} AND (person."personId" IN (${Prisma.join(ids)})
      OR EXISTS (SELECT 1 FROM "Person" alias WHERE alias."mergedInto"=person."personId"
        AND alias."personId" IN (${Prisma.join(ids)}))))`,
    );
  }
  if (filters.favorite !== undefined) {
    const member = { userId: userId() };
    const favorite = Prisma.sql`SELECT 1 FROM "PhotoFavorite" fav WHERE fav."photoId" = p."photoId" AND fav."userId" = ${member.userId}`;
    const selected = filters.favorite === 'true';
    add(
      { Favorites: selected ? { some: member } : { none: member } },
      selected ? Prisma.sql`EXISTS (${favorite})` : Prisma.sql`NOT EXISTS (${favorite})`,
    );
  }
  if (filters.rating?.length) {
    const ratingSql = Prisma.sql`SELECT 1 FROM "PhotoRating" r WHERE r."photoId"=p."photoId" AND r."userId"=${userId()}`;
    add(
      {
        OR: filters.rating.map((rating) => ({
          Ratings:
            rating === 'unrated'
              ? { none: { userId: userId() } }
              : { some: { userId: userId(), rating: Number(rating) } },
        })),
      },
      Prisma.sql`(${Prisma.join(
        filters.rating.map((rating) =>
          rating === 'unrated'
            ? Prisma.sql`NOT EXISTS (${ratingSql})`
            : Prisma.sql`EXISTS (${ratingSql} AND r.rating=${Number(rating)})`,
        ),
        ' OR ',
      )})`,
    );
  }
  if (filters.untagged) add({ PhotoTag: { none: {} } }, Prisma.sql`NOT EXISTS (${tags})`);
  if (filters.tagIds?.length) {
    if (filters.tagMatch === 'all') {
      for (const tagId of filters.tagIds)
        add(
          { PhotoTag: { some: { tagId } } },
          Prisma.sql`EXISTS (${tags} AND pt."tagId"=${tagId})`,
        );
    } else {
      add(
        { PhotoTag: { some: { tagId: { in: filters.tagIds } } } },
        Prisma.sql`EXISTS (${tags} AND pt."tagId" IN (${Prisma.join(filters.tagIds)}))`,
      );
    }
  }
  if (albumId !== undefined)
    add(
      { AlbumPhoto: { some: { albumId } } },
      Prisma.sql`EXISTS (SELECT 1 FROM "AlbumPhoto" a WHERE a."photoId"=p."photoId" AND a."albumId"=${albumId})`,
    );
  if (filters.timelineFrom || filters.timelineTo) {
    const range = dateRange(filters.timelineFrom, filters.timelineTo);
    add(
      { timelineLocal: range },
      Prisma.sql`(${Prisma.join(
        [
          ...(range.gte ? [Prisma.sql`p."timelineLocal" >= ${range.gte}::timestamp`] : []),
          ...(range.lte ? [Prisma.sql`p."timelineLocal" <= ${range.lte}::timestamp`] : []),
        ],
        ' AND ',
      )})`,
    );
  }
  if (filters.orientation?.length) {
    const ratios = {
      landscape: Prisma.sql`p.ratio > 1`,
      portrait: Prisma.sql`p.ratio < 1`,
      square: Prisma.sql`p.ratio = 1`,
    };
    add(
      {
        OR: filters.orientation.map((orientation) => ({
          ratio:
            orientation === 'landscape'
              ? { gt: 1 }
              : orientation === 'portrait'
                ? { lt: 1 }
                : { equals: 1 },
        })),
      },
      Prisma.sql`(${Prisma.join(
        filters.orientation.map((o) => ratios[o]),
        ' OR ',
      )})`,
    );
  }
  const exif = Prisma.sql`SELECT 1 FROM "Exif" ex WHERE ex."photoId"=p."photoId"`;
  if (filters.cameraMake?.length)
    add(
      { Exif: { is: { cameraMake: { in: filters.cameraMake } } } },
      Prisma.sql`EXISTS (${exif} AND ex."cameraMake" IN (${Prisma.join(filters.cameraMake)}))`,
    );
  if (filters.cameraModel?.length)
    add(
      { Exif: { is: { cameraModel: { in: filters.cameraModel } } } },
      Prisma.sql`EXISTS (${exif} AND ex."cameraModel" IN (${Prisma.join(filters.cameraModel)}))`,
    );
  const columns = {
    iso: Prisma.sql`ex.iso`,
    exposureTime: Prisma.sql`ex."exposureTime"`,
    fNumber: Prisma.sql`ex."fNumber"`,
  };
  for (const [field, min, max] of [
    ['iso', filters.isoMin, filters.isoMax],
    ['exposureTime', filters.exposureTimeMin, filters.exposureTimeMax],
    ['fNumber', filters.fNumberMin, filters.fNumberMax],
  ] as const) {
    if (min !== undefined || max !== undefined) {
      add(
        {
          Exif: {
            is: {
              [field]: {
                ...(min !== undefined && { gte: min }),
                ...(max !== undefined && { lte: max }),
              },
            },
          },
        },
        Prisma.sql`EXISTS (${exif}
        ${min === undefined ? Prisma.empty : Prisma.sql`AND ${columns[field]} >= ${min}`}
        ${max === undefined ? Prisma.empty : Prisma.sql`AND ${columns[field]} <= ${max}`})`,
      );
    }
  }
  return {
    where: and.length > 1 ? { AND: and } : and[0],
    sql: predicates.length ? Prisma.join(predicates, ' AND ') : undefined,
  };
}
