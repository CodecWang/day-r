import { basename, dirname, isAbsolute, normalize, relative, sep } from 'node:path';

import { currentMember, fileScope, Prisma } from '@day-r/db';
import { storageLabels, photoBoundary } from '@day-r/dto';
import type {
  BatchResult,
  MapPointsDto,
  MapQuery,
  PlaceDto,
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
import {
  containsPath,
  isPrivatePath,
  isTrashPath,
  libraryStorage,
  storageDisplayPath,
  storageSourceContains,
  type StorageConfig,
} from '@day-r/queue';

import type { ApiDaos, Database } from '../database.ts';
import { NotFoundError, ServiceUnavailableError } from '../http-errors.ts';
import { groupByDate } from './group-by-date.ts';
import type { MapData } from './map-data.ts';
import { photoFilter } from './photo-filters.ts';
import { photoPreview } from './photo-preview.ts';
import { literalLike, normalizeTagName } from './search-text.ts';

export function createPhotoService(
  database: Database,
  getPlaces?: MapData['places'],
  storage?: StorageConfig,
) {
  const display = (path: string) => (storage ? storageDisplayPath(storage, path) : path);
  let places: Awaited<ReturnType<MapData['places']>>;
  const resolved = new Map<string, PlaceDto | undefined>();
  async function refreshPlaces() {
    const active = await getPlaces?.();
    if (active !== places) {
      places = active;
      resolved.clear();
    }
  }
  function locate(lat: number | null, lng: number | null) {
    if (
      !places ||
      lat === null ||
      lng === null ||
      (!lat && !lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180
    )
      return;
    const key = `${lat},${lng}`;
    if (!resolved.has(key)) {
      if (resolved.size >= 50000) resolved.clear();
      resolved.set(key, places.lookup(lat, lng));
    }
    return resolved.get(key);
  }

  async function searchLocations(q?: string, exactPlace?: string) {
    if (!q && !exactPlace) return;
    await refreshPlaces();
    if (!places) return;
    const includes = q ? places.search(q) : undefined;
    const exact = exactPlace ? places.search(exactPlace, true) : undefined;
    if ((q && !includes) || (exactPlace && !exact)) return;
    const matches: string[] = [];
    const photos = await database.daos.photo.locationCandidates();
    for (const { photoId, Exif } of photos) {
      if (!Exif) continue;
      const place = locate(Exif.gpsLatitude, Exif.gpsLongitude);
      if (place && (!includes || includes(place)) && (!exact || exact(place)))
        matches.push(photoId);
    }
    return matches;
  }

  async function patchAttributes(dao: ApiDaos, photoIds: string[], body: PhotoAttributesBody) {
    const photos = await dao.photo.lockByPhotoIds(photoIds);
    if (photos.length !== photoIds.length) throw new NotFoundError('Photo');
    if (body.tags && body.tags.operation !== 'clear') {
      const tags = await dao.tag.lockByTagIds(body.tags.tagIds);
      if (tags.length !== body.tags.tagIds.length) throw new NotFoundError('Tag');
    }
    await dao.photo.updateAttributes(photoIds, body.rating);
    if (body.favorite !== undefined) await dao.photo.setFavorite(photoIds, body.favorite);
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
    async mapPoints({ albumId, region, ...filters }: MapQuery): Promise<MapPointsDto> {
      await checkAlbum(albumId);
      const { total, photos } = await database.daos.photo.mapPhotos(
        photoFilter(filters, albumId).where,
      );
      const points: MapPointsDto['points'] = [];
      await refreshPlaces();
      const matchesRegion = region ? places?.search(region) : undefined;
      for (const { photoId, Exif, Ratings } of photos) {
        if (!Exif) continue;
        const { gpsLatitude: lat, gpsLongitude: lng } = Exif;
        if (
          lat !== null &&
          lng !== null &&
          Math.abs(lat) <= 90 &&
          Math.abs(lng) <= 180 &&
          (lat !== 0 || lng !== 0)
        ) {
          const place = locate(lat, lng);
          if (region && (!place || !matchesRegion?.(place))) continue;
          points.push({
            photoId,
            lat,
            lng,
            rating: Ratings[0]?.rating ?? null,
            place,
          });
        }
      }
      return {
        total: region ? points.length : total,
        points,
        ...(places && { placesEnabled: true }),
      };
    },

    updateAttributes(photoId: string, body: PhotoAttributesBody): Promise<PhotoAttributesDto> {
      return database.transaction(async (dao) => {
        await patchAttributes(dao, [photoId], body);
        const photo = await dao.photo.findByPhotoId(photoId);
        if (!photo) throw new NotFoundError('Photo');
        return {
          photoId,
          favorite: photo.favorite,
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
      return database.daos.photo.listCameraOptions(photoFilter({}, albumId).where);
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
          where: { title: { contains: literalLike(q), mode: 'insensitive' } },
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
      const locations =
        query.region || query.place
          ? ((await searchLocations(query.region, query.place)) ?? [])
          : undefined;
      if (query.mode && query.q) {
        await checkAlbum(albumId);
        const hybrid = query.mode === 'hybrid';
        const filter = photoFilter({ ...query, q: undefined }, albumId);
        const keyword = hybrid
          ? photoFilter(
              { q: query.q },
              undefined,
              fileScope(await database.library.sources()),
              await searchLocations(query.q),
            )
          : undefined;
        const metadata = keyword?.where && {
          AND: [keyword.where, ...(filter.where ? [filter.where] : [])],
          ...(locations && { photoId: { in: locations } }),
        };
        // Exclude metadata matches across the entire result set, not just this page.
        const visual = keyword ? { AND: filter.where, NOT: keyword.where } : filter.where;
        const [count, ranking] = await Promise.all([
          metadata ? database.daos.photo.count(metadata) : 0,
          database.semantic
            .rank(query.q, filter.sql, locations, keyword?.sql)
            .catch((error: unknown) => {
              if (!hybrid || !(error instanceof ServiceUnavailableError)) throw error;
              return null;
            }),
        ]);
        const { matches, broader } = ranking ?? { matches: [], broader: [] };
        const ranked = query.broader ? broader : matches;
        const metadataTake = Math.max(0, Math.min(query.take, count - query.skip));
        const start = Math.max(0, query.skip - count);
        const page = ranked.slice(start, start + query.take - metadataTake);
        const groups: PhotoListDto['groups'] = [];
        if (metadata && metadataTake) {
          const exact = await database.daos.photo.list({
            where: metadata,
            orderBy: [{ timelineLocal: 'desc' }, { photoId: 'desc' }],
            skip: query.skip,
            take: metadataTake,
          });
          if (exact.length) groups.push({ title: 'metadata', photos: exact.map(photoPreview) });
        }
        const items = page.length
          ? await database.daos.photo.list({
              where: { photoId: { in: page }, AND: visual },
            })
          : [];
        const previews = new Map(items.map((photo) => [photo.photoId, photoPreview(photo)]));
        const photos = page.flatMap((id) => previews.get(id) ?? []);
        if (photos.length) groups.push({ title: hybrid ? 'visual' : '', photos });
        return {
          groups,
          total: count + ranked.length,
          broaderTotal: count + broader.length,
          ...(!ranking && { visualUnavailable: true as const }),
          skip: query.skip,
          take: query.take,
        };
      }
      const files = query.q ? fileScope(await database.library.sources()) : undefined;
      const locationIds = await searchLocations(query.q);
      function conditions(scope?: string) {
        const filter = photoFilter(query, scope, files, locationIds).where;
        return locations ? { photoId: { in: locations }, AND: filter } : filter;
      }
      const where = conditions();
      const field = query.orderBy === 'timelineAt' ? 'timelineLocal' : 'createdAt';
      const boundary =
        query.cursor && query.cursor !== 'start' ? photoBoundary(query.cursor) : undefined;
      const backwards = boundary?.[0] === 'before';
      const direction = backwards ? (query.order === 'asc' ? 'desc' : 'asc') : query.order;
      const ascending = direction === 'asc';
      let pageWhere = where;
      if (boundary) {
        const [, stamp, photoId] = boundary;
        const date = new Date(stamp);
        const compare = ascending ? 'gt' : 'lt';
        // The inclusive bound gives PostgreSQL an index start even with the ID tie-break.
        pageWhere = {
          AND: where,
          [field]: ascending ? { gte: date } : { lte: date },
          OR: [
            { [field]: { [compare]: date } },
            { [field]: date, photoId: { [compare]: photoId } },
          ],
        };
      }
      const options = {
        ...(pageWhere && { where: pageWhere }),
        orderBy: [{ [field]: direction }, { photoId: direction }],
        skip: boundary ? 0 : query.skip,
        take: query.take + (boundary ? 1 : 0),
      };
      await checkAlbum(albumId);

      const [photos, total] = await Promise.all([
        albumId === undefined
          ? database.daos.photo.list(options)
          : database.daos.photo.listByAlbumId(albumId, options),
        boundary ? undefined : database.daos.photo.count(conditions(albumId)),
      ]);

      const more = photos.length > query.take;
      if (more) photos.pop();
      if (backwards) photos.reverse();
      const first = photos[0];
      const last = photos.at(-1);
      const cursors = query.cursor
        ? {
            nextCursor:
              last && (total !== undefined ? query.skip + photos.length < total : backwards || more)
                ? `after|${last[field].toISOString()}|${last.photoId}`
                : null,
            previousCursor:
              first && (backwards ? more : query.skip > 0)
                ? `before|${first[field].toISOString()}|${first.photoId}`
                : null,
          }
        : {};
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
      return { groups, total, skip: query.skip, take: query.take, ...cursors };
    },

    async timeline(query: PhotoTimelineQuery, albumId?: string): Promise<PhotoTimelineEntry[]> {
      await checkAlbum(albumId);
      const filter = photoFilter(query, albumId, undefined, await searchLocations(query.q)).sql;
      const locations = query.region ? ((await searchLocations(query.region)) ?? []) : undefined;
      if (locations?.length === 0) return [];
      const condition = locations
        ? Prisma.sql`p."photoId" = ANY(${locations}::text[]) ${filter ? Prisma.sql`AND (${filter})` : Prisma.empty}`
        : filter;
      const months = await database.daos.photo.listMonths(query.orderBy, condition, query.timeZone);
      if (query.order === 'desc') months.reverse();
      let offset = 0;
      return months.map(({ month, count }) => {
        const entry = { month, offset };
        offset += count;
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

      const labels = storageLabels(sources.map((source) => display(source.path)));
      if (photo.Exif) await refreshPlaces();
      const member = currentMember();
      const scoped = storage && libraryStorage(storage, member.managedPath);
      const files = [...photo.PhotoFile]
        .filter(({ filePath, sourceId }) => {
          if (isTrashPath(filePath)) return false;
          if (!isPrivatePath(filePath)) return true;
          const source = sources.find(({ id }) => id === sourceId);
          return scoped && source?.enabled && storageSourceContains(scoped, source.path, filePath);
        })
        .sort((a, b) => a.id - b.id)
        .map(({ fileName, filePath, sourceId }) => {
          if (member.demo)
            return {
              name: fileName || basename(filePath),
              directory: null,
              sourceNumber: null,
              sourceLabel: null,
              fullPath: null,
            };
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
            sourceLabel: index < 0 ? null : labels[index],
            fullPath: index < 0 ? null : display(normalize(filePath)),
          };
        });
      return {
        ...photoPreview(photo),
        place: photo.Exif ? locate(photo.Exif.gpsLatitude, photo.Exif.gpsLongitude) : undefined,
        ...(people.length && { people }),
        files,
        fileSize: photo.fileSize === null ? null : Number(photo.fileSize),
        width: photo.width,
        height: photo.height,
        favorite: photo.favorite,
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
                captureTimeSource: photo.Exif.captureTimeSource,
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

    trash(photoIds: string[]): Promise<BatchResult> {
      return database.deletion.trash(photoIds);
    },
  };
}

export type PhotoService = ReturnType<typeof createPhotoService>;
