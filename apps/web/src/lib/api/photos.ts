import {
  batchResultSchema,
  photoDetailDtoSchema,
  photoFilterOptionsDtoSchema,
  photoListDtoSchema,
  photoSuggestionsDtoSchema,
  photoTimelineDtoSchema,
  taskAcceptedSchema,
  uploadConflictsSchema,
  storageLabels,
  type PhotoListQuery,
  type PhotoTimelineQuery,
  type AnimationDto,
  type ThumbnailDto,
  photoAttributesDtoSchema,
  type PhotoAttributesBody,
  type PhotoAttributesBatchBody,
  type PrepareDownloadInput,
  preparedDownloadSchema,
} from '@day-r/dto';

import { request, queryString, json, fetchResponse } from './client';
import { counted } from './pagination';

// Older servers omit file display labels.
const photoResponseSchema = photoDetailDtoSchema.extend({
  files: photoDetailDtoSchema.shape.files.element
    .partial({ sourceLabel: true })
    .transform((file) => {
      const { fullPath, directory, sourceLabel } = file;
      if (sourceLabel !== undefined || !fullPath || !directory)
        return { ...file, sourceLabel: sourceLabel ?? null };
      const path = fullPath.startsWith('/') ? fullPath : fullPath.replaceAll('\\', '/');
      const parent = path.slice(0, path.lastIndexOf('/'));
      const root = directory === '/' ? parent : parent.slice(0, -directory.length);
      return { ...file, sourceLabel: storageLabels([root || '/'])[0] };
    })
    .array(),
});

export const thumbnailUrl = (
  id: string,
  thumbnail: Pick<ThumbnailDto | AnimationDto, 'type' | 'version'>,
  trash = false,
) =>
  `/api/v1/photos/${encodeURIComponent(id)}/thumbnails${trash ? '/trash' : ''}?${new URLSearchParams(
    {
      type: thumbnail.type,
      v: thumbnail.version,
    },
  )}`;

export const checkOriginal = async (photoId: string) => {
  const path = `/photos/${encodeURIComponent(photoId)}/download`;
  await fetchResponse(path, { method: 'HEAD', cache: 'no-store' });
  return `/api/v1${path}`;
};

export const prepareDownload = (input: PrepareDownloadInput) =>
  request('/downloads', preparedDownloadSchema, json('POST', input));

export const updatePhotoAttributes = (photoId: string, body: PhotoAttributesBody) =>
  request(
    `/photos/${encodeURIComponent(photoId)}/attributes`,
    photoAttributesDtoSchema,
    json('PATCH', body),
  );

export const updatePhotoAttributesBatch = (body: PhotoAttributesBatchBody) =>
  request('/photos/attributes', batchResultSchema, json('PATCH', body));

export const getPhotoFilterOptions = (albumId?: string, signal?: AbortSignal) =>
  request(
    `${albumId ? `/albums/${encodeURIComponent(albumId)}` : ''}/photos/filter-options`,
    photoFilterOptionsDtoSchema,
    { signal },
  );

export const listPhotos = (
  query:
    | PhotoListQuery
    | (Omit<PhotoListQuery, 'orderBy' | 'order' | 'timeline'> & {
        mode: 'semantic' | 'hybrid';
      }),
  albumId?: string,
  signal?: AbortSignal,
  previousTotal?: number,
) =>
  request(
    `${albumId ? `/albums/${encodeURIComponent(albumId)}` : ''}/photos?${queryString(query)}`,
    photoListDtoSchema,
    { signal },
  ).then((page) => counted(page, previousTotal));

export const getPhotoSuggestions = (q: string, signal?: AbortSignal) =>
  request(`/photos/search-suggestions?${queryString({ q })}`, photoSuggestionsDtoSchema, {
    signal,
  });

export const getPhoto = (id: string, signal?: AbortSignal) =>
  request(`/photos/${encodeURIComponent(id)}`, photoResponseSchema, { signal });

export const getPhotoTimeline = (
  query: PhotoTimelineQuery,
  albumId?: string,
  signal?: AbortSignal,
) =>
  request(
    `${albumId ? `/albums/${encodeURIComponent(albumId)}` : ''}/photos/timeline?${queryString(query)}`,
    photoTimelineDtoSchema,
    { signal },
  );

export const deletePhotos = (photoIds: string[]) =>
  request('/photos', batchResultSchema, json('DELETE', { photoIds }));

export const checkUpload = (targetDir: string, names: string[], signal: AbortSignal) =>
  request('/photos/upload/preflight', uploadConflictsSchema, {
    ...json('POST', { targetDir, names }),
    signal,
  });

export const uploadPhotos = (body: FormData) =>
  request('/photos/upload', taskAcceptedSchema, { method: 'POST', body });
