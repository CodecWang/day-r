import {
  albumDtoSchema,
  albumDatesSchema,
  type AlbumCreateBody,
  albumListDtoSchema,
  albumPhotoPickerDtoSchema,
  albumPhotosPatchResultSchema,
  type AlbumPhotosPatchBody,
  batchResultSchema,
  type AlbumListQuery,
  type AlbumUpdateBody,
} from '@day-r/dto';

import { request, queryString, json } from './client';
import { PAGE_SIZE, type PhotoPage, counted } from './pagination';

export const listAlbums = (query: AlbumListQuery, signal?: AbortSignal) =>
  request(`/albums?${queryString(query)}`, albumListDtoSchema, { signal });

export const getAlbum = (id: string) =>
  request(`/albums/${encodeURIComponent(id)}`, albumDtoSchema);

export const createAlbum = (body: AlbumCreateBody) =>
  request('/albums', albumDtoSchema, json('POST', body));

export const getAlbumCaptureRange = (id: string) =>
  request(`/albums/${encodeURIComponent(id)}/capture-range`, albumDatesSchema);

export const updateAlbum = (id: string, body: AlbumUpdateBody) =>
  request(`/albums/${encodeURIComponent(id)}`, albumDtoSchema, json('PUT', body));

export const deleteAlbum = (id: string) =>
  request('/albums', batchResultSchema, json('DELETE', { albumIds: [id] }));

export const updateAlbumPhotos = (id: string, photoIds: string[], method: 'POST' | 'DELETE') =>
  request(
    `/albums/${encodeURIComponent(id)}/photos`,
    batchResultSchema,
    json(method, { photoIds }),
  );

export const setAlbumCover = (id: string, photoId: string | null) =>
  request(`/albums/${encodeURIComponent(id)}/cover`, albumDtoSchema, json('PUT', { photoId }));

export const getAlbumPickerPhotos = (
  id: string,
  { skip, cursor, total }: PhotoPage,
  signal?: AbortSignal,
) =>
  request(
    `/albums/${encodeURIComponent(id)}/photo-picker?${queryString({
      timeline: 'month',
      orderBy: 'timelineAt',
      order: 'desc',
      skip: String(skip),
      cursor,
      take: String(PAGE_SIZE),
    })}`,
    albumPhotoPickerDtoSchema,
    { signal },
  ).then((page) => {
    if (total === undefined && page.memberCount === undefined)
      throw new Error('Missing initial album member count');
    return counted(page, total);
  });

export const patchAlbumPhotos = (id: string, body: AlbumPhotosPatchBody) =>
  request(
    `/albums/${encodeURIComponent(id)}/photos`,
    albumPhotosPatchResultSchema,
    json('PATCH', body),
  );
