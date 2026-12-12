import { randomBytes } from 'node:crypto';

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

async function requireAlbum(dao: ApiDaos, albumId: string) {
  const album = await dao.album.findByAlbumId(albumId);
  if (!album) {
    throw new NotFoundError('Album');
  }
  return album;
}

export function createAlbumService(database: Database) {
  return {
    async list(query: AlbumListQuery): Promise<AlbumListDto> {
      const [albums, total] = await Promise.all([
        database.daos.album.list({
          orderBy: { createdAt: 'desc' },
          skip: query.skip,
          take: query.take,
        }),
        database.daos.album.count(),
      ]);
      const groups = groupByDate(albums, (album) => album.createdAt, query.groupBy, 'desc').map(
        ({ title, items }) => ({
          title,
          albums: items.map(({ _count, createdAt, Photo, ...album }) => ({
            ...album,
            createdAt: createdAt.toISOString(),
            photosCount: _count.AlbumPhoto,
            cover: Photo ? photoPreview(Photo) : null,
          })),
        }),
      );
      return { groups, total, skip: query.skip, take: query.take };
    },

    findByAlbumId(albumId: string): Promise<AlbumDto> {
      return requireAlbum(database.daos, albumId);
    },

    create(body: AlbumCreateBody): Promise<AlbumDto> {
      return database.daos.album.create({
        title: body.title,
        albumId: randomBytes(6).toString('base64url'),
      });
    },

    update(albumId: string, body: AlbumUpdateBody): Promise<AlbumDto> {
      return database.daos.album.update(albumId, body);
    },

    deleteByAlbumIds(albumIds: string[]): Promise<BatchResult> {
      return database.daos.album.deleteByAlbumIds(albumIds);
    },

    setCover(albumId: string, photoId: string | null): Promise<AlbumDto> {
      return database.daos.album.setCover(albumId, photoId);
    },

    addPhotos(albumId: string, photoIds: string[]): Promise<BatchResult> {
      return database.transaction(async (dao) => {
        await requireAlbum(dao, albumId);
        const result = await dao.album.addPhotos(albumId, photoIds);
        await dao.album.setCover(albumId, photoIds[0]);
        return result;
      });
    },

    removePhotos(albumId: string, photoIds: string[]): Promise<BatchResult> {
      return database.transaction(async (dao) => {
        const album = await requireAlbum(dao, albumId);
        const result = await dao.album.removePhotos(albumId, photoIds);
        if (album.coverId !== null && photoIds.includes(album.coverId)) {
          await dao.album.setCover(albumId, null);
        }
        return result;
      });
    },

    patchPhotos(albumId: string, body: AlbumPhotosPatchBody): Promise<AlbumPhotosPatchResult> {
      return database.transaction(async (dao) => {
        const album = await requireAlbum(dao, albumId);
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
      await requireAlbum(database.daos, albumId);
      const members = await database.daos.album.findPhotoIds(albumId, photoIds);
      return members.map((member) => member.photoId);
    },
  };
}

export type AlbumService = ReturnType<typeof createAlbumService>;
