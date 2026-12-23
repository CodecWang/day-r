import type { Prisma } from '../../../generated/prisma/client.js';
import { libraryId, userId, visibleLibraryItems } from '../scope.js';
import { tagSelect } from './tag.js';

export const albumSelect = () =>
  ({
    albumId: true,
    demoOwnerId: true,
    title: true,
    coverId: true,
    Pins: { where: { userId: userId() }, select: { userId: true } },
    featured: true,
    startDate: true,
    endDate: true,
  }) as const satisfies Prisma.AlbumSelect;

export const photoSelect = {
  photoId: true,
  blurHash: true,
  timelineAt: true,
  ratio: true,
  Thumbnail: {
    select: { type: true, size: true, width: true, height: true, format: true, filePath: true },
  },
} as const satisfies Prisma.PhotoSelect;

export const albumListSelect = (where: Prisma.PhotoWhereInput) =>
  ({
    ...albumSelect(),
    createdDay: true,
    createdAt: true,
    _count: { select: { AlbumPhoto: { where: { Photo: where } } } },
    Photo: { where, select: photoSelect },
  }) as const satisfies Prisma.AlbumSelect;

export const photoDetailsInclude = () =>
  ({
    Exif: true,
    Thumbnail: true,
    PhotoFile: { where: { Source: { libraryId: libraryId() } } },
    PhotoTag: {
      where: { Tag: visibleLibraryItems() },
      select: { Tag: { select: tagSelect } },
      orderBy: [{ createdAt: 'asc' }, { tagId: 'asc' }],
    },
  }) as const satisfies Prisma.PhotoInclude;
