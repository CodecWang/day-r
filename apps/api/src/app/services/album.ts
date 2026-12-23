import { randomBytes } from 'node:crypto';

import { demoOwnerId } from '@day-r/db';
import type {
  AlbumCreateBody,
  AlbumDto,
  AlbumListDto,
  AlbumListQuery,
  AlbumUpdateBody,
  AlbumPhotosPatchBody,
  AlbumPhotosPatchResult,
  BatchResult,
} from '@day-r/dto';

import type { ApiDaos, Database } from '../database.ts';
import { NotFoundError } from '../http-errors.ts';
import { groupByDate } from './group-by-date.ts';
import { photoPreview } from './photo-preview.ts';

function albumDto(album: Awaited<ReturnType<typeof requireAlbum>>): AlbumDto {
  return {
    albumId: album.albumId,
    ...(album.temporary && { temporary: true }),
    title: album.title,
    coverId: album.coverId,
    pinned: album.pinned,
    featured: album.featured,
    startDate: album.startDate?.toISOString().slice(0, 10) ?? null,
    endDate: album.endDate?.toISOString().slice(0, 10) ?? null,
  };
}

function albumDates({ startDate, endDate }: AlbumUpdateBody) {
  if (startDate === undefined) return {};
  return {
    startDate: startDate ? new Date(startDate) : null,
    endDate: endDate && endDate !== startDate ? new Date(endDate) : null,
  };
}

async function requireAlbum(dao: ApiDaos, albumId: string, editing = false) {
  const album = await dao.album.findByAlbumId(albumId);
  if (!album || (editing && demoOwnerId() !== null && !album.temporary)) {
    throw new NotFoundError('Album');
  }
  return album;
}

export function createAlbumService(database: Database) {
  async function requirePhotos(dao: ApiDaos, photoIds: string[]) {
    if (photoIds.length && (await dao.photo.lockByPhotoIds(photoIds)).length !== photoIds.length) {
      throw new NotFoundError('Photo');
    }
  }

  return {
    async list(query: AlbumListQuery): Promise<AlbumListDto> {
      const where = query.scope ? { [query.scope]: true } : undefined;
      const [albums, total] = await Promise.all([
        query.sort === 'pinned' && query.scope !== 'pinned'
          ? database.daos.album.list({
              where,
              orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }, { albumId: 'desc' }],
              skip: query.skip,
              take: query.take,
            })
          : database.daos.album.listByDate(query.skip, query.take, query.scope),
        database.daos.album.count(where),
      ]);
      const groups = groupByDate(
        albums,
        (album) => album.startDate ?? album.createdDay,
        query.groupBy,
        'desc',
      ).map(({ title, items }) => ({
        title,
        albums: items.map(({ _count, createdAt, Photo, ...album }) => ({
          ...albumDto(album),
          createdAt: createdAt.toISOString(),
          photosCount: _count.AlbumPhoto,
          cover: Photo ? photoPreview(Photo) : null,
        })),
      }));
      return { groups, total, skip: query.skip, take: query.take };
    },

    async findByAlbumId(albumId: string): Promise<AlbumDto> {
      return albumDto(await requireAlbum(database.daos, albumId));
    },

    async captureRange(albumId: string) {
      await requireAlbum(database.daos, albumId);
      const { _min, _max } = await database.daos.album.captureRange(albumId);
      const startDate = _min.timelineLocal?.toISOString().slice(0, 10) ?? null;
      const endDate = _max.timelineLocal?.toISOString().slice(0, 10) ?? null;
      return { startDate, endDate: endDate === startDate ? null : endDate };
    },

    async create(body: AlbumCreateBody): Promise<AlbumDto> {
      return albumDto(
        await database.daos.album.create({
          title: body.title,
          ...albumDates(body),
          albumId: randomBytes(6).toString('base64url'),
        }),
      );
    },

    async update(albumId: string, body: AlbumUpdateBody): Promise<AlbumDto> {
      const { startDate, endDate, ...fields } = body;
      return albumDto(
        await database.daos.album.update(albumId, {
          ...fields,
          ...albumDates({ startDate, endDate }),
        }),
      );
    },

    async deleteByAlbumIds(albumIds: string[]): Promise<BatchResult> {
      const owner = demoOwnerId();
      if (
        owner !== null &&
        (await database.daos.album.count({ demoOwnerId: owner, albumId: { in: albumIds } })) !==
          albumIds.length
      )
        throw new NotFoundError('Album');
      return database.daos.album.deleteByAlbumIds(albumIds);
    },

    async setCover(albumId: string, photoId: string | null): Promise<AlbumDto> {
      return database.transaction(async (dao) => {
        if (photoId) await requirePhotos(dao, [photoId]);
        return albumDto(await dao.album.setCover(albumId, photoId));
      });
    },

    addPhotos(albumId: string, photoIds: string[]): Promise<BatchResult> {
      return database.transaction(async (dao) => {
        await requireAlbum(dao, albumId, true);
        await requirePhotos(dao, photoIds);
        const result = await dao.album.addPhotos(albumId, photoIds);
        await dao.album.setCover(albumId, photoIds[0]);
        return result;
      });
    },

    removePhotos(albumId: string, photoIds: string[]): Promise<BatchResult> {
      return database.transaction(async (dao) => {
        const album = await requireAlbum(dao, albumId, true);
        const result = await dao.album.removePhotos(albumId, photoIds);
        if (album.coverId !== null && photoIds.includes(album.coverId)) {
          await dao.album.setCover(albumId, null);
        }
        return result;
      });
    },

    patchPhotos(albumId: string, body: AlbumPhotosPatchBody): Promise<AlbumPhotosPatchResult> {
      return database.transaction(async (dao) => {
        const album = await requireAlbum(dao, albumId, true);
        await requirePhotos(dao, body.addPhotoIds);
        const added = body.addPhotoIds.length
          ? await dao.album.addPhotos(albumId, body.addPhotoIds)
          : { count: 0 };
        const removed = body.removePhotoIds.length
          ? await dao.album.removePhotos(albumId, body.removePhotoIds)
          : { count: 0 };
        if (album.coverId !== null && body.removePhotoIds.includes(album.coverId)) {
          await dao.album.setCover(albumId, null);
        } else if (album.coverId === null && body.addPhotoIds.length) {
          await dao.album.setCoverIfEmpty(albumId, body.addPhotoIds[0]);
        }
        return { added: added.count, removed: removed.count };
      });
    },

    async photoMembership(albumId: string, photoIds: string[]): Promise<string[]> {
      await requireAlbum(database.daos, albumId, true);
      const members = await database.daos.album.findPhotoIds(albumId, photoIds);
      return members.map((member) => member.photoId);
    },
  };
}

export type AlbumService = ReturnType<typeof createAlbumService>;
