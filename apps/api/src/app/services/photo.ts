import { basename, dirname, isAbsolute, normalize, relative, sep } from 'node:path';

import { fileScope } from '@day-r/db';
import type {
  BatchResult,
  PhotoDetailDto,
  PhotoFilterOptionsDto,
  PhotoListDto,
  PhotoListQuery,
  PhotoSuggestionsDto,
  PhotoTimelineEntry,
  PhotoTimelineQuery,
  PhotoAttributesBody,
  PhotoAttributesDto,
} from '@day-r/dto';
import { containsPath } from '@day-r/queue';

import type { ApiDaos, Database } from '../database.ts';
import { NotFoundError } from '../http-errors.ts';
import { groupByDate } from './group-by-date.ts';
import { photoFilterWhere } from './photo-filters.ts';
import { photoPreview } from './photo-preview.ts';
import { literalLike, normalizeTagName } from './search-text.ts';

export function createPhotoService(database: Database) {
  async function patchAttributes(dao: ApiDaos, photoIds: string[], body: PhotoAttributesBody) {
    const photos = await dao.photo.lockByPhotoIds(photoIds);
    if (photos.length !== photoIds.length) throw new NotFoundError('Photo');
    if (body.tags && body.tags.operation !== 'clear') {
      const tags = await dao.tag.lockByTagIds(body.tags.tagIds);
      if (tags.length !== body.tags.tagIds.length) throw new NotFoundError('Tag');
    }
    await dao.photo.updateAttributes(photoIds, body.rating);
    if (body.tags?.operation === 'replace') {
      await dao.photo.removeTags(photoIds);
      await dao.photo.addTags(photoIds, body.tags.tagIds);
    } else if (body.tags?.operation === 'add') {
      await dao.photo.addTags(photoIds, body.tags.tagIds);
    } else if (body.tags) {
      await dao.photo.removeTags(
        photoIds,
        body.tags.operation === 'clear' ? undefined : body.tags.tagIds,
      );
    }
  }

  async function checkAlbum(albumId?: string) {
    if (albumId !== undefined && !(await database.daos.album.findByAlbumId(albumId))) {
      throw new NotFoundError('Album');
    }
  }

  return {
    updateAttributes(photoId: string, body: PhotoAttributesBody): Promise<PhotoAttributesDto> {
      return database.transaction(async (dao) => {
        await patchAttributes(dao, [photoId], body);
        const photo = await dao.photo.findByPhotoId(photoId);
        if (!photo) throw new NotFoundError('Photo');
        return {
          photoId,
          rating: photo.rating,
          tags: photo.PhotoTag.map(({ Tag }) => Tag),
        };
      });
    },

    updateManyAttributes(photoIds: string[], body: PhotoAttributesBody): Promise<BatchResult> {
      return database.transaction(async (dao) => {
        await patchAttributes(dao, photoIds, body);
        return { count: photoIds.length };
      });
    },

    async filterOptions(albumId?: string): Promise<PhotoFilterOptionsDto> {
      await checkAlbum(albumId);
      return database.daos.photo.listCameraOptions(photoFilterWhere({}, albumId));
    },

    async suggestions(q: string): Promise<PhotoSuggestionsDto> {
      const [tags, albums, { people }] = await Promise.all([
        database.daos.tag.list(
          {
            normalizedName: { contains: literalLike(normalizeTagName(q)) },
            PhotoTag: { some: {} },
          },
          0,
          3,
        ),
        database.daos.album.list({
          where: { title: { contains: literalLike(q) } },
          orderBy: [{ title: 'asc' }, { albumId: 'asc' }],
          take: 3,
        }),
        database.people.list({ q, group: 'all', skip: 0, take: 3 }),
      ]);
      return {
        ...(people.length && { people }),
        tags: tags.map(({ tagId, name }) => ({ tagId, name })),
        albums: albums.map(({ albumId, title }) => ({ albumId, title })),
      };
    },

    async list(query: PhotoListQuery, albumId?: string): Promise<PhotoListDto> {
      const files = query.q ? fileScope(await database.library.sources()) : undefined;
      const where = photoFilterWhere(query, undefined, files);
      const field = query.orderBy === 'timelineAt' ? 'timelineLocal' : 'createdAt';
      const options = {
        ...(where && { where }),
        orderBy: [{ [field]: query.order }, { photoId: query.order }],
        skip: query.skip,
        take: query.take,
      };
      await checkAlbum(albumId);

      const [photos, total] = await Promise.all([
        albumId === undefined
          ? database.daos.photo.list(options)
          : database.daos.photo.listByAlbumId(albumId, options),
        database.daos.photo.count(photoFilterWhere(query, albumId, files)),
      ]);

      const groups = groupByDate(
        photos,
        (photo) => photo[field],
        query.timeline,
        query.order,
        query.orderBy === 'createdAt' ? query.timeZone : 'UTC',
      ).map(({ title, items }) => ({
        title,
        photos: items.map((photo) => ({
          ...photoPreview(photo),
          ...(query.orderBy === 'createdAt' && { createdAt: photo.createdAt.toISOString() }),
        })),
      }));
      return { groups, total, skip: query.skip, take: query.take };
    },

    async timeline(query: PhotoTimelineQuery, albumId?: string): Promise<PhotoTimelineEntry[]> {
      await checkAlbum(albumId);
      const dates = await database.daos.photo.listDates(
        query.orderBy,
        photoFilterWhere(
          query,
          albumId,
          query.q ? fileScope(await database.library.sources()) : undefined,
        ),
      );
      let offset = 0;
      return groupByDate(
        dates,
        (date) => date,
        'month',
        query.order,
        query.orderBy === 'createdAt' ? query.timeZone : 'UTC',
      ).map(({ title: month, items }) => {
        const entry = { month, offset };
        offset += items.length;
        return entry;
      });
    },

    async findByPhotoId(photoId: string): Promise<PhotoDetailDto> {
      const [photo, sources, people] = await Promise.all([
        database.daos.photo.findByPhotoId(photoId, true),
        database.library.sources(),
        database.people.forPhoto(photoId),
      ]);
      if (!photo) {
        throw new NotFoundError('Photo');
      }

      const files = [...photo.PhotoFile]
        .sort((a, b) => a.id - b.id)
        .map(({ fileName, filePath, sourceId }) => {
          const parent = dirname(filePath);
          const index = sources.findIndex(
            ({ id, path, enabled }) =>
              id === sourceId && enabled && isAbsolute(path) && containsPath(path, parent),
          );
          return {
            name: fileName || basename(filePath),
            directory:
              index < 0 ? null : '/' + relative(sources[index].path, parent).split(sep).join('/'),
            sourceNumber: index >= 0 && sources.length > 1 ? index + 1 : null,
            fullPath: index < 0 ? null : normalize(filePath),
          };
        });
      return {
        ...photoPreview(photo),
        ...(people.length && { people }),
        files,
        fileSize: photo.fileSize === null ? null : Number(photo.fileSize),
        width: photo.width,
        height: photo.height,
        rating: photo.rating,
        tags: photo.PhotoTag.map(({ Tag }) => Tag),
        modifiedTime: photo.modifiedTime.toISOString(),
        timelineLocal: photo.timelineLocal.toISOString().slice(0, 19),
        exif:
          photo.Exif === null
            ? null
            : {
                shotTime: photo.Exif.shotTime?.toISOString() ?? null,
                shotOffsetMinutes: photo.Exif.shotOffsetMinutes,
                cameraMake: photo.Exif.cameraMake,
                cameraModel: photo.Exif.cameraModel,
                iso: photo.Exif.iso,
                exposureTime: photo.Exif.exposureTime,
                fNumber: photo.Exif.fNumber,
                gpsLatitude: photo.Exif.gpsLatitude,
                gpsLongitude: photo.Exif.gpsLongitude,
              },
      };
    },

    deleteByPhotoIds(photoIds: string[]): Promise<BatchResult> {
      return database.transaction(async (dao) => {
        const rows = await dao.photo.lockByPhotoIds(photoIds);
        const ids = rows.map(({ photoId }) => photoId);
        await dao.album.clearCoversByPhotoIds(ids);
        return dao.photo.deleteByPhotoIds(ids);
      });
    },
  };
}

export type PhotoService = ReturnType<typeof createPhotoService>;
