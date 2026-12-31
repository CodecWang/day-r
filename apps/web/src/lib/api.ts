import { z } from 'zod';

import {
  albumDtoSchema,
  albumDatesSchema,
  type AlbumCreateBody,
  albumListDtoSchema,
  albumPhotoPickerDtoSchema,
  albumPhotosPatchResultSchema,
  type AlbumPhotosPatchBody,
  batchResultSchema,
  trashListSchema,
  deletionPreviewSchema,
  deletionHistorySchema,
  deletionProgressSchema,
  deletionResultSchema,
  emptyTrashPreviewSchema,
  type EmptyTrashRequest,
  storageSummarySchema,
  duplicatesPageSchema,
  type DuplicatesQuery,
  type DeletionPreview,
  type DeletionRequest,
  facesPageSchema,
  faceClearPreviewSchema,
  faceSettingsSchema,
  semanticStatusSchema,
  semanticQuerySchema,
  type SemanticAction,
  peoplePageSchema,
  personSchema,
  type FaceAction,
  type PersonAction,
  type PeopleQuery,
  photoDetailDtoSchema,
  photoFilterOptionsDtoSchema,
  photoListDtoSchema,
  mapPointsDtoSchema,
  type MapQuery,
  photoSuggestionsDtoSchema,
  libraryStatsDtoSchema,
  photoActivityDtoSchema,
  photoTimelineDtoSchema,
  contentSourcesSchema,
  contentSourcesSaveResultSchema,
  taskAcceptedSchema,
  uploadConflictsSchema,
  taskDtoSchema,
  taskListDtoSchema,
  taskActivityDtoSchema,
  type TaskListQuery,
  storageRootsDtoSchema,
  storageBrowseDtoSchema,
  storageBrowseQuerySchema,
  storageLabels,
  type AlbumListQuery,
  type AlbumUpdateBody,
  type PhotoListQuery,
  type PhotoListDto,
  type PhotoTimelineQuery,
  type ContentSourcesUpdate,
  type PhotoGroupDto,
  type AlbumGroupDto,
  type PaginationDto,
  type AnimationDto,
  type ThumbnailDto,
  tagDtoSchema,
  tagListDtoSchema,
  photoAttributesDtoSchema,
  type TagListQuery,
  type PhotoAttributesBody,
  type PhotoAttributesBatchBody,
  type PrepareDownloadInput,
  preparedDownloadSchema,
} from '@day-r/dto';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export class NetworkError extends Error {}

export class DeletionTaskError extends Error {
  constructor(
    public failed: number | null,
    options?: ErrorOptions,
  ) {
    super(failed === null ? 'File deletion status unknown' : 'File deletion failed', options);
  }
}

export const sessionExpiredEvent = 'dayr:session-expired';

const sessionUserSchema = z.object({
  username: z.string(),
  role: z.enum(['OWNER', 'EDITOR', 'VIEWER']),
  systemAdmin: z.boolean(),
  managed: z.boolean().optional(),
  userId: z.int().positive().optional(),
  libraryId: z.int().positive().optional(),
});
const sessionSchema = z.union([
  z.object({ setupRequired: z.boolean(), user: z.null(), expiresAt: z.null() }),
  z.object({
    setupRequired: z.literal(false),
    user: sessionUserSchema,
    expiresAt: z.iso.datetime(),
  }),
  z.object({
    setupRequired: z.literal(false),
    user: z.null(),
    unassigned: z.string(),
    expiresAt: z.iso.datetime(),
  }),
]);
export type SessionUser = z.infer<typeof sessionUserSchema>;
export type Session = z.infer<typeof sessionSchema>;

// Older servers omit display labels and folder creation capability.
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
const folderResponseSchema = storageBrowseDtoSchema.partial({ writable: true });

let currentLibrary: number | undefined;
export function setRequestLibrary(libraryId?: number) {
  currentLibrary = libraryId;
}

async function fetchResponse(path: string, init?: RequestInit) {
  const requestLibrary = currentLibrary;
  const response = await fetch(`/api/v1${path}`, {
    ...init,
    headers: {
      ...(requestLibrary && { 'X-DayR-Library': String(requestLibrary) }),
      ...(init?.body && !(init.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...init?.headers,
      ...(init?.method && init.method.toUpperCase() !== 'GET' ? { 'X-DayR-Request': '1' } : {}),
    },
  }).catch((error: unknown) => {
    if (error instanceof TypeError && !init?.signal?.aborted) {
      throw new NetworkError('Network request failed', { cause: error });
    }
    throw error;
  });

  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/') && typeof window !== 'undefined') {
      window.dispatchEvent(new Event(sessionExpiredEvent));
    }
    const body: unknown = await response.json().catch(() => null);
    const details =
      body &&
      typeof body === 'object' &&
      'error' in body &&
      body.error &&
      typeof body.error === 'object'
        ? body.error
        : undefined;
    const message =
      details && 'message' in details && typeof details.message === 'string'
        ? details.message
        : response.statusText;
    const code =
      details && 'code' in details && typeof details.code === 'string' ? details.code : undefined;
    if (
      requestLibrary === currentLibrary &&
      (code === 'LIBRARY_CHANGED' || code === 'MEMBERSHIP_REQUIRED')
    )
      window.location.replace('/photos');
    throw new ApiError(response.status, message || `HTTP ${response.status}`, code);
  }

  return response;
}

export async function request<T>(
  path: string,
  schema: { parse: (value: unknown) => T },
  init?: RequestInit,
): Promise<T> {
  const response = await fetchResponse(path, init);
  return schema.parse(response.status === 204 ? undefined : await response.json());
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

async function deleteAndWait(path: string, body: unknown) {
  const { taskId } = await request(path, deletionResultSchema, json('POST', body));
  if (!taskId) return;
  // The worker runs asynchronously. Never repeat a submitted operation if polling fails.
  const signal = AbortSignal.timeout(90_000);
  for (;;) {
    const status = await request(`/deletions/${taskId}`, deletionProgressSchema, {
      signal,
      cache: 'no-store',
    }).catch((cause: unknown) => {
      throw new DeletionTaskError(null, { cause });
    });
    if (!status.pending) {
      if (status.failed) throw new DeletionTaskError(status.failed);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

export const queryString = (query: object) =>
  new URLSearchParams(
    Object.entries(query)
      .filter(([, value]) => value !== undefined)
      .flatMap(([key, value]) =>
        (Array.isArray(value) ? value : [value]).map((item) => [key, String(item)]),
      ),
  );

export const PAGE_SIZE = 10;

export type PhotoPage = { skip: number; cursor?: string; total?: number };

function counted<T extends PhotoListDto>(page: T, previousTotal?: number) {
  const total = page.total ?? previousTotal;
  if (total === undefined) throw new Error('Missing initial photo count');
  return { ...page, total };
}

export function nextPhotoPage(page: PhotoListDto & { total: number }): PhotoPage | undefined {
  if (page.nextCursor === null) return;
  if (page.nextCursor)
    return { skip: page.skip + page.take, cursor: page.nextCursor, total: page.total };
  const skip = nextPageOffset(page);
  return skip === undefined ? undefined : { skip };
}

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

export const api = {
  mapPoints: (query: MapQuery, signal?: AbortSignal) => {
    const params = queryString(query);
    return request(`/map/points${params.size ? `?${params}` : ''}`, mapPointsDtoSchema, { signal });
  },
  checkOriginal: async (photoId: string) => {
    const path = `/photos/${encodeURIComponent(photoId)}/download`;
    await fetchResponse(path, { method: 'HEAD', cache: 'no-store' });
    return `/api/v1${path}`;
  },
  prepareDownload: (input: PrepareDownloadInput) =>
    request('/downloads', preparedDownloadSchema, json('POST', input)),
  session: (signal?: AbortSignal) =>
    request('/auth/session', sessionSchema, { signal, cache: 'no-store' }),
  invitation: (token: string) =>
    request(
      '/auth/invitation',
      z.object({
        name: z.string(),
        role: z.enum(['EDITOR', 'VIEWER']),
        primary: z.boolean().optional(),
      }),
      json('POST', { token }),
    ),
  register: (token: string, registration: { username: string; password: string }) =>
    request('/auth/join', sessionSchema, json('POST', { token, registration })),
  acceptInvitation: (token: string) =>
    request('/auth/join', z.object({ libraryId: z.int().positive() }), json('POST', { token })),
  changeLibrary: (input: { name: string; paths?: string[] } | { libraryId: number }) =>
    request(
      'name' in input ? '/libraries' : '/libraries/switch',
      z.object({ libraryId: z.number() }),
      json('POST', input),
    ),
  signIn: (credentials: { username: string; password: string; code?: string }) =>
    request(
      credentials.code === undefined ? '/auth/login' : '/auth/setup',
      sessionSchema,
      json('POST', credentials),
    ),
  logout: () => request('/auth/logout', { parse: () => undefined }, { method: 'POST' }),
  changeUsername: (body: { currentPassword: string; newUsername: string }) =>
    request('/auth/change-username', sessionSchema, json('POST', body)),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    request('/auth/change-password', { parse: () => undefined }, json('POST', body)),
  faceSettings: (signal?: AbortSignal) =>
    request('/people/settings', faceSettingsSchema, { signal }),
  faceClearPreview: (signal: AbortSignal) =>
    request('/people/settings/clear-preview', faceClearPreviewSchema, { signal }),
  semanticStatus: (signal?: AbortSignal) => request('/semantic', semanticStatusSchema, { signal }),
  parseSemanticQuery: (q: string, signal: AbortSignal) =>
    request(`/semantic/parse?${queryString({ q })}`, semanticQuerySchema, { signal }),
  changeSemantic: (action: SemanticAction) =>
    request('/semantic', semanticStatusSchema, json('PATCH', { action })),
  changeFaceSettings: (body: FaceAction) =>
    request('/people/settings', faceSettingsSchema, json('POST', body)),
  people: (query: PeopleQuery, signal?: AbortSignal) =>
    request(`/people?${queryString(query)}`, peoplePageSchema, { signal }),
  faces: (id: string, skip: number, signal?: AbortSignal) =>
    request(
      `/people/${encodeURIComponent(id)}/faces?${queryString({ skip, take: 40 })}`,
      facesPageSchema,
      { signal },
    ),
  changePerson: (id: string, body: PersonAction) =>
    request(
      `/people/${encodeURIComponent(id)}`,
      personSchema.pick({ personId: true }),
      json('POST', body),
    ),
  tags: (query: TagListQuery, signal?: AbortSignal) =>
    request(`/tags?${queryString(query)}`, tagListDtoSchema, { signal }),
  createTag: (name: string) => request('/tags', tagDtoSchema, json('POST', { name })),
  renameTag: (tagId: string, name: string) =>
    request(`/tags/${encodeURIComponent(tagId)}`, tagDtoSchema, json('PATCH', { name })),
  deleteTag: (tagId: string) =>
    request(`/tags/${encodeURIComponent(tagId)}`, batchResultSchema, { method: 'DELETE' }),
  photoAttributes: (photoId: string, body: PhotoAttributesBody) =>
    request(
      `/photos/${encodeURIComponent(photoId)}/attributes`,
      photoAttributesDtoSchema,
      json('PATCH', body),
    ),
  batchPhotoAttributes: (body: PhotoAttributesBatchBody) =>
    request('/photos/attributes', batchResultSchema, json('PATCH', body)),
  photoFilterOptions: (albumId?: string, signal?: AbortSignal) =>
    request(
      `${albumId ? `/albums/${encodeURIComponent(albumId)}` : ''}/photos/filter-options`,
      photoFilterOptionsDtoSchema,
      { signal },
    ),
  photos: (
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
    ).then((page) => counted(page, previousTotal)),
  photoSuggestions: (q: string, signal?: AbortSignal) =>
    request(`/photos/search-suggestions?${queryString({ q })}`, photoSuggestionsDtoSchema, {
      signal,
    }),
  photo: (id: string, signal?: AbortSignal) =>
    request(`/photos/${encodeURIComponent(id)}`, photoResponseSchema, { signal }),
  libraryStats: (timeZone: string | undefined, signal?: AbortSignal) =>
    request(`/photos/library-stats?${queryString({ timeZone })}`, libraryStatsDtoSchema, {
      signal,
    }),
  photoActivity: (end: string, signal?: AbortSignal) =>
    request(`/photos/activity?end=${encodeURIComponent(end)}`, photoActivityDtoSchema, { signal }),
  photoTimeline: (query: PhotoTimelineQuery, albumId?: string, signal?: AbortSignal) =>
    request(
      `${albumId ? `/albums/${encodeURIComponent(albumId)}` : ''}/photos/timeline?${queryString(query)}`,
      photoTimelineDtoSchema,
      { signal },
    ),
  deletePhotos: (photoIds: string[]) =>
    request('/photos', batchResultSchema, json('DELETE', { photoIds })),
  trash: (signal: AbortSignal) => request('/trash/photos', trashListSchema, { signal }),
  purgePreview: (photoIds: string[] | undefined, signal: AbortSignal) =>
    request(
      photoIds ? '/trash/photos/purge-preview' : '/trash/photos/empty-preview',
      emptyTrashPreviewSchema,
      {
        ...json('POST', photoIds ? { photoIds } : {}),
        signal,
      },
    ),
  purge: (photoIds: string[] | undefined, { snapshot }: EmptyTrashRequest) =>
    deleteAndWait(
      photoIds ? '/trash/photos/purge' : '/trash/photos/empty',
      photoIds ? { photoIds, snapshot } : { snapshot },
    ),
  trashCount: (signal: AbortSignal) =>
    request('/trash/photos/count', batchResultSchema, { signal }),
  restore: (photoIds: string[]) =>
    request('/trash/photos/restore', batchResultSchema, json('POST', { photoIds })),
  deletionPreview: (photoIds: string[], signal: AbortSignal) =>
    request('/trash/photos/deletion-preview', deletionPreviewSchema, {
      ...json('POST', { photoIds }),
      signal,
    }),
  storageSummary: (signal: AbortSignal) =>
    request('/storage/summary', storageSummarySchema, { signal }),
  duplicates: (query: DuplicatesQuery, signal: AbortSignal) =>
    request(`/storage/duplicates?${queryString(query)}`, duplicatesPageSchema, { signal }),
  deleteCopies: (photoIds: string[], files: DeletionPreview['files']) => {
    const sources = new Map(files.map((file) => [file.sourceId, file.revision]));
    return deleteAndWait('/photos/delete-copies', {
      photoIds,
      deleteFileIds: files.map((file) => file.id),
      sourceVersions: Array.from(sources, ([id, revision]) => ({ id, revision })),
    } satisfies DeletionRequest);
  },
  deletions: (signal: AbortSignal) => request('/deletions', deletionHistorySchema, { signal }),
  retryDeletion: (taskId: string, fileId: number) =>
    deleteAndWait('/deletions/retry', { taskId, fileIds: [fileId] }),
  albums: (query: AlbumListQuery, signal?: AbortSignal) =>
    request(
      `/albums?${new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]))}`,
      albumListDtoSchema,
      { signal },
    ),
  album: (id: string) => request(`/albums/${encodeURIComponent(id)}`, albumDtoSchema),
  createAlbum: (body: AlbumCreateBody) => request('/albums', albumDtoSchema, json('POST', body)),
  albumCaptureRange: (id: string) =>
    request(`/albums/${encodeURIComponent(id)}/capture-range`, albumDatesSchema),
  updateAlbum: (id: string, body: AlbumUpdateBody) =>
    request(`/albums/${encodeURIComponent(id)}`, albumDtoSchema, json('PUT', body)),
  deleteAlbum: (id: string) =>
    request('/albums', batchResultSchema, json('DELETE', { albumIds: [id] })),
  albumPhotos: (id: string, photoIds: string[], method: 'POST' | 'DELETE') =>
    request(
      `/albums/${encodeURIComponent(id)}/photos`,
      batchResultSchema,
      json(method, { photoIds }),
    ),
  cover: (id: string, photoId: string | null) =>
    request(`/albums/${encodeURIComponent(id)}/cover`, albumDtoSchema, json('PUT', { photoId })),
  albumPhotoPicker: (id: string, { skip, cursor, total }: PhotoPage, signal?: AbortSignal) =>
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
    }),
  patchAlbumPhotos: (id: string, body: AlbumPhotosPatchBody) =>
    request(
      `/albums/${encodeURIComponent(id)}/photos`,
      albumPhotosPatchResultSchema,
      json('PATCH', body),
    ),
  contentSources: () => request('/content-sources', contentSourcesSchema),
  saveContentSources: (body: ContentSourcesUpdate) =>
    request('/content-sources', contentSourcesSaveResultSchema, json('PUT', body)),
  storageRoots: (signal?: AbortSignal) =>
    request('/storage/roots', storageRootsDtoSchema, { signal }),
  createDirectory: (path: string, name: string) =>
    request('/storage/directories', storageBrowseQuerySchema, json('POST', { path, name })),
  storageDirectories: (path: string, signal?: AbortSignal, newLibrary = false) =>
    request(
      `/storage/directories?${new URLSearchParams({ path, ...(newLibrary && { newLibrary: '1' }) })}`,
      folderResponseSchema,
      {
        signal,
      },
    ),
  scan: (photoDirs?: string[], deep?: boolean) =>
    request(
      '/photos/scan',
      taskAcceptedSchema,
      photoDirs || deep ? json('POST', { photoDirs, deep }) : { method: 'POST' },
    ),
  uploadPreflight: (targetDir: string, names: string[], signal: AbortSignal) =>
    request('/photos/upload/preflight', uploadConflictsSchema, {
      ...json('POST', { targetDir, names }),
      signal,
    }),
  upload: (body: FormData) =>
    request('/photos/upload', taskAcceptedSchema, { method: 'POST', body }),
  maintain: (type: 'metadata-refresh' | 'preview', force: boolean) =>
    request(`/photos/${type}`, taskAcceptedSchema, json('POST', { force })),
  tasks: (query: TaskListQuery, signal?: AbortSignal) =>
    request(
      `/photos/tasks?${new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)]))}`,
      taskListDtoSchema,
      { signal },
    ),
  taskActivity: (since?: string, signal?: AbortSignal) =>
    request(
      `/photos/tasks/activity${since ? `?${new URLSearchParams({ since })}` : ''}`,
      taskActivityDtoSchema,
      { signal },
    ),
  taskById: (id: string, signal?: AbortSignal) =>
    request(`/photos/tasks/${encodeURIComponent(id)}`, taskDtoSchema, { signal }),
};

export function nextPageOffset({ skip, take, total }: PaginationDto): number | undefined {
  const next = skip + take;
  return next < total ? next : undefined;
}

// The API groups each page independently, so boundary groups must be merged.
export function mergePhotoPages(pages: PhotoGroupDto[][]): PhotoGroupDto[] {
  const groups = new Map<string, PhotoGroupDto>();
  const seen = new Set<string>();
  for (const page of pages)
    for (const group of page) {
      const target = groups.get(group.title) ?? { title: group.title, photos: [] };
      for (const photo of group.photos)
        if (!seen.has(photo.photoId)) {
          target.photos.push(photo);
          seen.add(photo.photoId);
        }
      groups.set(group.title, target);
    }
  return [...groups.values()];
}

export function mergeAlbumPages(pages: AlbumGroupDto[][]): AlbumGroupDto[] {
  const groups = new Map<string, AlbumGroupDto>();
  const seen = new Set<string>();
  for (const page of pages)
    for (const group of page) {
      const target = groups.get(group.title) ?? { title: group.title, albums: [] };
      for (const album of group.albums)
        if (!seen.has(album.albumId)) {
          target.albums.push(album);
          seen.add(album.albumId);
        }
      groups.set(group.title, target);
    }
  return [...groups.values()];
}
