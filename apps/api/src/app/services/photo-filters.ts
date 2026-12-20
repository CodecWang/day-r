import { userId, type Prisma } from '@day-r/db';
import type { PhotoConditions } from '@day-r/dto';

import { literalLike, normalizeTagName } from './search-text.ts';

// These are calendar fields, not UTC instants or 24-hour intervals.
function dateRange(from?: string, to?: string) {
  return {
    ...(from && { gte: new Date(`${from}T00:00:00Z`) }),
    ...(to && { lte: new Date(`${to}T23:59:59Z`) }),
  };
}

export function photoFilterWhere(
  filters: PhotoConditions,
  albumId?: string,
  files?: Prisma.PhotoFileWhereInput,
  locationIds?: string[],
): Prisma.PhotoWhereInput | undefined {
  const and: Prisma.PhotoWhereInput[] = [];
  const visible = { hidden: false, Index: { enabled: true } };
  if (filters.q) {
    and.push({
      OR: [
        {
          PhotoFile: {
            some: { ...files, fileName: { contains: literalLike(filters.q), mode: 'insensitive' } },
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
    });
  }
  if (filters.scopeTagId) and.push({ PhotoTag: { some: { tagId: filters.scopeTagId } } });
  for (const ids of [
    filters.scopePersonId ? [filters.scopePersonId] : undefined,
    filters.personIds,
  ]) {
    if (!ids?.length) continue;
    const personId = { in: ids };
    and.push({
      Face: {
        some: {
          Person: {
            ...visible,
            OR: [{ personId }, { Aliases: { some: { personId } } }],
          },
        },
      },
    });
  }
  if (filters.rating?.length) {
    and.push({
      OR: filters.rating.map((rating) => ({
        Ratings:
          rating === 'unrated'
            ? { none: { userId: userId() } }
            : { some: { userId: userId(), rating: Number(rating) } },
      })),
    });
  }
  if (filters.untagged) and.push({ PhotoTag: { none: {} } });
  if (filters.tagIds?.length) {
    if (filters.tagMatch === 'all') {
      and.push(...filters.tagIds.map((tagId) => ({ PhotoTag: { some: { tagId } } })));
    } else {
      and.push({ PhotoTag: { some: { tagId: { in: filters.tagIds } } } });
    }
  }
  if (albumId !== undefined) and.push({ AlbumPhoto: { some: { albumId } } });
  if (filters.timelineFrom || filters.timelineTo) {
    and.push({ timelineLocal: dateRange(filters.timelineFrom, filters.timelineTo) });
  }
  if (filters.orientation?.length) {
    and.push({
      OR: filters.orientation.map((orientation) => ({
        ratio:
          orientation === 'landscape'
            ? { gt: 1 }
            : orientation === 'portrait'
              ? { lt: 1 }
              : { equals: 1 },
      })),
    });
  }
  if (filters.cameraMake?.length)
    and.push({ Exif: { is: { cameraMake: { in: filters.cameraMake } } } });
  if (filters.cameraModel?.length)
    and.push({ Exif: { is: { cameraModel: { in: filters.cameraModel } } } });
  for (const [field, min, max] of [
    ['iso', filters.isoMin, filters.isoMax],
    ['exposureTime', filters.exposureTimeMin, filters.exposureTimeMax],
    ['fNumber', filters.fNumberMin, filters.fNumberMax],
  ] as const) {
    if (min !== undefined || max !== undefined) {
      and.push({
        Exif: {
          is: {
            [field]: {
              ...(min !== undefined && { gte: min }),
              ...(max !== undefined && { lte: max }),
            },
          },
        },
      });
    }
  }
  return and.length > 1 ? { AND: and } : and[0];
}
