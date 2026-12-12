import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api, nextPageOffset, PAGE_SIZE } from '@/lib/api';
import { useAppStore } from '@/lib/store';
import type { PhotoFilters } from '@day-r/dto';

export function usePhotoFilterOptions(albumId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['photos', 'filter-options', albumId ?? null],
    queryFn: ({ signal }) => api.photoFilterOptions(albumId, signal),
    enabled,
  });
}

export function usePhotos(albumId?: string, start = 0, filters: PhotoFilters = {}) {
  const timeline = useAppStore((state) => state.timeline);
  const orderBy = useAppStore((state) => state.orderBy);
  const order = useAppStore((state) => state.order);
  return useInfiniteQuery({
    queryKey: ['photos', albumId ?? null, { timeline, orderBy, order, start, filters }],
    initialPageParam: Math.max(0, start - PAGE_SIZE),
    queryFn: ({ pageParam, signal }) =>
      api.photos(
        {
          ...filters,
          timeline, orderBy, order, skip: pageParam,
          take: start > 0 && pageParam === Math.max(0, start - PAGE_SIZE) ? PAGE_SIZE * 3 : PAGE_SIZE,
        },
        albumId,
        signal,
      ),
    getNextPageParam: nextPageOffset,
    getPreviousPageParam: (first) => first.skip > 0 ? Math.max(0, first.skip - PAGE_SIZE) : undefined,
  });
}

export function usePhotoTimeline(albumId?: string, filters: PhotoFilters = {}) {
  const orderBy = useAppStore((state) => state.orderBy);
  const order = useAppStore((state) => state.order);
  return useQuery({
    queryKey: ['photos', 'timeline', albumId ?? null, { orderBy, order, filters }],
    queryFn: ({ signal }) => api.photoTimeline({ ...filters, orderBy, order }, albumId, signal),
  });
}

export function useAlbums(groupBy: 'none' | 'year' = 'none') {
  return useInfiniteQuery({
    queryKey: ['albums', groupBy],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      api.albums({ groupBy, skip: pageParam, take: PAGE_SIZE }, signal),
    getNextPageParam: nextPageOffset,
  });
}

export function invalidateLibraryQueries(client: QueryClient) {
  return Promise.all(
    ['photos', 'photo', 'albums', 'album'].map((key) =>
      client.invalidateQueries({ queryKey: [key] }),
    ),
  );
}

export function useLibraryMutation<T, V>(
  mutationFn: (value: V) => Promise<T>,
  onSuccess?: (value: T) => void,
  { invalidateOnSuccess = true }: { invalidateOnSuccess?: boolean } = {},
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async (value) => {
      if (invalidateOnSuccess) await invalidateLibraryQueries(client);
      onSuccess?.(value);
    },
  });
}
