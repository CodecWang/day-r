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
  deletionResultSchema,
  emptyTrashPreviewSchema,
  type EmptyTrashRequest,
  storageSummarySchema,
  duplicatesPageSchema,
  type DuplicatesQuery,
  type DeletionPreview,
  type DeletionRequest,
  facesPageSchema,
  faceSettingsSchema,
  peoplePageSchema,
  personSchema,
  type FaceAction,
  type PersonAction,
  type PeopleQuery,
  photoDetailDtoSchema,
  photoFilterOptionsDtoSchema,
  photoListDtoSchema,
  photoSuggestionsDtoSchema,
  photoTimelineDtoSchema,
  contentSourcesSchema,
  contentSourcesSaveResultSchema,
  taskAcceptedSchema,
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
  type PhotoTimelineQuery,
  type ContentSourcesUpdate,
  type PhotoGroupDto,
  type AlbumGroupDto,
  type PaginationDto,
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

export const sessionExpiredEvent = 'dayr:session-expired';

export type SessionUser = {
  username: string;
  role: 'OWNER' | 'EDITOR' | 'VIEWER';
  systemAdmin: boolean;
};

export type Session =
  | { setupRequired: boolean; user: null; expiresAt: null }
  | { setupRequired: false; user: SessionUser; expiresAt: string };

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

const sessionSchema = {
  parse(value: unknown): Session {
    const invalid = new Error('Invalid session');
    if (
      !value ||
      typeof value !== 'object' ||
      !('user' in value) ||
      !('expiresAt' in value) ||
      !('setupRequired' in value)
    )
      throw invalid;
    const { user, setupRequired, expiresAt } = value;
    if (user === null && expiresAt === null && typeof setupRequired === 'boolean') {
      return { user, setupRequired, expiresAt };
    }
    if (
      setupRequired !== false ||
      typeof expiresAt !== 'string' ||
      !Number.isFinite(Date.parse(expiresAt)) ||
      !user ||
      typeof user !== 'object' ||
      !('username' in user) ||
      typeof user.username !== 'string' ||
      !('role' in user) ||
      (user.role !== 'OWNER' && user.role !== 'EDITOR' && user.role !== 'VIEWER') ||
      !('systemAdmin' in user) ||
      typeof user.systemAdmin !== 'boolean'
    )
      throw invalid;
    return {
      setupRequired,
      expiresAt,
      user: { username: user.username, role: user.role, systemAdmin: user.systemAdmin },
    };
  },
};

async function fetchResponse(path: string, init?: RequestInit) {
  const response = await fetch(`/api/v1${path}`, {
    ...init,
    headers: {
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

const queryString = (query: object) =>
  new URLSearchParams(
    Object.entries(query)
      .filter(([, value]) => value !== undefined)
      .flatMap(([key, value]) =>
        (Array.isArray(value) ? value : [value]).map((item) => [key, String(item)]),
      ),
  );

export const PAGE_SIZE = 10;

export const thumbnailUrl = (
  id: string,
  thumbnail: Pick<ThumbnailDto, 'type' | 'version'>,
  trash = false,
) =>
  `/api/v1/photos/${encodeURIComponent(id)}/thumbnails${trash ? '/trash' : ''}?${new URLSearchParams(
    {
      type: thumbnail.type,
      v: thumbnail.version,
    },
  )}`;

export const api = {
  checkOriginal: async (photoId: string) => {
    const path = `/photos/${encodeURIComponent(photoId)}/download`;
    await fetchResponse(path, { method: 'HEAD', cache: 'no-store' });
    return `/api/v1${path}`;
  },
  prepareDownload: (input: PrepareDownloadInput) =>
    request('/downloads', preparedDownloadSchema, json('POST', input)),
  session: (signal?: AbortSignal) =>
    request('/auth/session', sessionSchema, { signal, cache: 'no-store' }),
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
  photos: (query: PhotoListQuery, albumId?: string, signal?: AbortSignal) =>
    request(
      `${albumId ? `/albums/${encodeURIComponent(albumId)}` : ''}/photos?${queryString(query)}`,
      photoListDtoSchema,
      { signal },
    ),
  photoSuggestions: (q: string, signal?: AbortSignal) =>
    request(`/photos/search-suggestions?${queryString({ q })}`, photoSuggestionsDtoSchema, {
      signal,
    }),
  photo: (id: string, signal?: AbortSignal) =>
    request(`/photos/${encodeURIComponent(id)}`, photoResponseSchema, { signal }),
  photoTimeline: (query: PhotoTimelineQuery, albumId?: string, signal?: AbortSignal) =>
    request(
      `${albumId ? `/albums/${encodeURIComponent(albumId)}` : ''}/photos/timeline?${queryString(query)}`,
      photoTimelineDtoSchema,
      { signal },
    ),
  deletePhotos: (photoIds: string[]) =>
    request('/photos', batchResultSchema, json('DELETE', { photoIds })),
  trash: (signal: AbortSignal) => request('/trash/photos', trashListSchema, { signal }),
  emptyTrashPreview: (deleteFiles: boolean, signal: AbortSignal) =>
    request('/trash/photos/empty-preview', emptyTrashPreviewSchema, {
      ...json('POST', { deleteFiles }),
      signal,
    }),
  emptyTrash: (body: EmptyTrashRequest) =>
    request('/trash/photos/empty', deletionResultSchema, json('POST', body)),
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
  deletePermanently: (photoIds: string[], copies: boolean, files: DeletionPreview['files']) => {
    const sources = new Map(files.map((file) => [file.sourceId, file.revision]));
    return request(
      copies ? '/photos/delete-copies' : '/trash/photos/purge',
      deletionResultSchema,
      json('POST', {
        photoIds,
        deleteFileIds: files.map((file) => file.id),
        sourceVersions: Array.from(sources, ([id, revision]) => ({ id, revision })),
      } satisfies DeletionRequest),
    );
  },
  deletions: (signal: AbortSignal) => request('/deletions', deletionHistorySchema, { signal }),
  retryDeletion: (taskId: string, fileId: number) =>
    request('/deletions/retry', batchResultSchema, json('POST', { taskId, fileIds: [fileId] })),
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
  albumPhotoPicker: (id: string, skip: number, signal?: AbortSignal) =>
    request(
      `/albums/${encodeURIComponent(id)}/photo-picker?${new URLSearchParams({
        timeline: 'month',
        orderBy: 'timelineAt',
        order: 'desc',
        skip: String(skip),
        take: String(PAGE_SIZE),
      })}`,
      albumPhotoPickerDtoSchema,
      { signal },
    ),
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
  storageDirectories: (path: string, signal?: AbortSignal) =>
    request(`/storage/directories?${new URLSearchParams({ path })}`, folderResponseSchema, {
      signal,
    }),
  scan: (photoDirs?: string[], deep?: boolean) =>
    request(
      '/photos/scan',
      taskAcceptedSchema,
      photoDirs || deep ? json('POST', { photoDirs, deep }) : { method: 'POST' },
    ),
  upload: (body: FormData) =>
    request('/photos/upload', taskAcceptedSchema, { method: 'POST', body }),
  maintain: (type: 'metadata-refresh' | 'preview', force: boolean) =>
    request(`/photos/${type}`, taskAcceptedSchema, json('POST', { force })),
  task: (type: 'scan' | 'upload', id: string, signal?: AbortSignal) =>
    request(`/photos/${type}/${encodeURIComponent(id)}`, taskDtoSchema, { signal }),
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
