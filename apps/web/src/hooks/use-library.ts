import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useTimeZone } from 'next-intl';
import { useMemo } from 'react';

import { listAlbums } from '@/lib/api/albums';
import { ApiError } from '@/lib/api/client';
import { getLocalMapSource } from '@/lib/api/maps';
import {
  mergeAlbumPages,
  mergePhotoPages,
  nextPageOffset,
  nextPhotoPage,
  type PhotoPage,
  PAGE_SIZE,
} from '@/lib/api/pagination';
import {
  getPhotoFilterOptions,
  listPhotos,
  getPhotoTimeline,
  updatePhotoAttributes,
  updatePhotoAttributesBatch,
} from '@/lib/api/photos';
import { listTags, createTag } from '@/lib/api/tags';
import type { SearchQuery } from '@/lib/photo-search';
import { photoDependencies, photoQuery } from '@/lib/queries';
import { invalidatePhotoAttributes } from '@/lib/query-invalidation';
import { useAppStore } from '@/lib/store';
import {
  tagNameSchema,
  type AlbumGroupDto,
  type AlbumListQuery,
  type PhotoAttributesBody,
  type PhotoGroupDto,
  type PhotoConditions,
  type TagDto,
  type TagListQuery,
} from '@day-r/dto';

export function usePhotoGroups(pages: { groups: PhotoGroupDto[] }[] | undefined) {
  return useMemo(() => mergePhotoPages(pages?.map((page) => page.groups) ?? []), [pages]);
}

export function useLocalMap(enabled = true) {
  return useQuery({
    queryKey: ['map-source'],
    queryFn: ({ signal }) => getLocalMapSource(signal),
    enabled,
  });
}

export function usePhotoFilterOptions(albumId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['photos', 'filter-options', albumId ?? null],
    queryFn: ({ signal }) => getPhotoFilterOptions(albumId, signal),
    enabled,
  });
}

function usePhotoSort() {
  const orderBy = useAppStore((state) => state.orderBy);
  const order = useAppStore((state) => state.order);
  const timeZone = useTimeZone();
  return { orderBy, order, ...(orderBy === 'createdAt' && { timeZone }) };
}

export type GalleryConditions = PhotoConditions & SearchQuery;

export function usePhotos(albumId?: string, start = 0, filters: GalleryConditions = {}) {
  const timeline = useAppStore((state) => state.timeline);
  const sort = usePhotoSort();
  const initialPageParam: PhotoPage = {
    skip: Math.max(0, start - PAGE_SIZE),
    cursor: filters.mode && filters.q ? undefined : 'start',
  };
  return useInfiniteQuery({
    meta: { ...photoDependencies(filters), photoList: true },
    queryKey: filters.mode
      ? ['photos', 'semantic', filters]
      : ['photos', albumId ?? null, { timeline, ...sort, start, filters }],
    initialPageParam,
    queryFn: ({ pageParam, signal, direction }) => {
      // React Query refetches a prepended first page forwards. Re-anchor that
      // window at its offset so a refresh also gets a fresh total.
      const cursor =
        direction === 'forward' && pageParam.cursor?.startsWith('before|')
          ? 'start'
          : pageParam.cursor;
      return listPhotos(
        filters.mode
          ? {
              ...filters,
              mode: filters.mode,
              q: filters.q,
              skip: pageParam.skip,
              cursor,
              take: 100,
            }
          : {
              ...filters,
              timeline,
              ...sort,
              skip: pageParam.skip,
              cursor,
              take:
                start > 0 && pageParam.skip === initialPageParam.skip ? PAGE_SIZE * 3 : PAGE_SIZE,
            },
        albumId,
        signal,
        cursor === 'start' ? undefined : pageParam.total,
      );
    },
    getNextPageParam: nextPhotoPage,
    getPreviousPageParam: (first) =>
      first.skip > 0 && first.previousCursor !== null
        ? {
            skip: Math.max(0, first.skip - PAGE_SIZE),
            cursor: first.previousCursor,
            total: first.total,
          }
        : undefined,
  });
}

export function usePhotoTimeline(albumId?: string, filters: GalleryConditions = {}) {
  const sort = usePhotoSort();
  const enabled = useAppStore((state) => state.showPhotoTimeline);
  return useQuery({
    enabled: enabled && !filters.mode,
    meta: photoDependencies(filters),
    queryKey: ['photos', 'timeline', albumId ?? null, { ...sort, filters }],
    queryFn: ({ signal }) => getPhotoTimeline({ ...filters, ...sort }, albumId, signal),
  });
}

export function useAlbums(
  groupBy: AlbumListQuery['groupBy'] = 'none',
  sort?: AlbumListQuery['sort'],
) {
  return useInfiniteQuery({
    queryKey: ['albums', groupBy, sort],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      listAlbums({ groupBy, ...(sort && { sort }), skip: pageParam, take: PAGE_SIZE }, signal),
    getNextPageParam: nextPageOffset,
  });
}

export function useScopedAlbums(
  scope: AlbumListQuery['scope'],
  groupBy: AlbumListQuery['groupBy'],
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['albums', scope ?? 'all', groupBy],
    enabled,
    queryFn: async ({ signal }) => {
      const pages: AlbumGroupDto[][] = [];
      let skip: number | undefined = 0;
      while (skip !== undefined) {
        const page = await listAlbums(
          { groupBy, ...(scope && { scope }), skip, take: 100 },
          signal,
        );
        pages.push(page.groups);
        skip = nextPageOffset(page);
      }
      return mergeAlbumPages(pages);
    },
  });
}

export function useBatchPhotoAttributesMutation(onSaved?: () => void) {
  return useLibraryMutation(
    updatePhotoAttributesBatch,
    (client, body) => invalidatePhotoAttributes(client, body.photoIds, body),
    onSaved,
  );
}

export function usePhotoAttributesMutation(
  onSaved?: (photoId: string, body: PhotoAttributesBody) => void,
) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: ['photo-attributes'],
    mutationFn: ({ photoId, body }: { photoId: string; body: PhotoAttributesBody }) =>
      updatePhotoAttributes(photoId, body),
    onMutate: async ({ photoId, body }) => {
      if (body.rating === undefined) return;
      const { queryKey } = photoQuery(photoId);
      await client.cancelQueries({ queryKey });
      const previous = client.getQueryData(queryKey);
      if (previous) {
        client.setQueryData(queryKey, {
          ...previous,
          rating: body.rating,
        });
      }
      return { previousRating: previous?.rating };
    },
    onError: (_error, { photoId }, context) => {
      const rating = context?.previousRating;
      if (rating === undefined) return;
      client.setQueryData(photoQuery(photoId).queryKey, (old) => (old ? { ...old, rating } : old));
    },
    onSuccess: async (attributes, { body }) => {
      const { queryKey } = photoQuery(attributes.photoId);
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, (old) => (old ? { ...old, ...attributes } : old));
      await invalidatePhotoAttributes(client, [attributes.photoId], body);
      onSaved?.(attributes.photoId, body);
    },
  });
}

export function useTags(
  search = '',
  albumId?: string,
  enabled = true,
  {
    suggestionsOnly = false,
    excludeTagIds,
  }: Pick<TagListQuery, 'excludeTagIds'> & { suggestionsOnly?: boolean } = {},
) {
  return useInfiniteQuery({
    enabled,
    queryKey: ['tags', 'list', albumId ?? null, search, { suggestionsOnly, excludeTagIds }],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      listTags(
        { search, albumId, excludeTagIds, skip: pageParam, take: suggestionsOnly ? 5 : 50 },
        signal,
      ),
    getNextPageParam: suggestionsOnly ? () => undefined : nextPageOffset,
  });
}

export function useSelectedTags(tagIds: string[]) {
  return useQuery({
    queryKey: ['tags', 'selected', tagIds],
    queryFn: ({ signal }) => listTags({ tagIds, skip: 0, take: 100 }, signal),
    enabled: tagIds.length > 0,
  });
}

export function useTagsByNames(tagNames: string[], enabled = true) {
  return useQuery({
    queryKey: ['tags', 'names', tagNames],
    queryFn: ({ signal }) => listTags({ tagNames, skip: 0, take: 100 }, signal),
    enabled: enabled && tagNames.length > 0,
  });
}

export function useTagCreation(search: string, tags: TagDto[], onCreated: (tag: TagDto) => void) {
  const name = tagNameSchema.safeParse(search);
  const key = name.success ? name.data.toLowerCase().normalize('NFC') : undefined;
  const exact = tags.some((tag) => tag.name.toLowerCase().normalize('NFC') === key);
  const mutation = useLibraryMutation(
    createTag,
    (client) => client.invalidateQueries({ queryKey: ['tags'] }),
    onCreated,
  );
  const conflict =
    mutation.error instanceof ApiError && mutation.error.code === 'TAG_NAME_CONFLICT';
  return { name, exact, mutation, conflict };
}

export function useLibraryMutation<T, V>(
  mutationFn: (value: V) => Promise<T>,
  refresh: ((client: QueryClient, variables: V, saved: T) => Promise<unknown>) | false,
  onSuccess?: (value: T) => void,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async (value, variables) => {
      if (refresh) await refresh(client, variables, value);
      onSuccess?.(value);
    },
  });
}
