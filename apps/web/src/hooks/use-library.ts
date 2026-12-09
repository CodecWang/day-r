import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, PAGE_SIZE } from '@/lib/api';
import { useAppStore } from '@/lib/store';

export function usePhotos(albumId?: string) {
  const timeline = useAppStore((state) => state.timeline);
  const orderBy = useAppStore((state) => state.orderBy);
  const order = useAppStore((state) => state.order);
  return useInfiniteQuery({
    queryKey: ['photos', albumId ?? null, { timeline, orderBy, order }],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      api.photos({ timeline, orderBy, order, skip: pageParam, take: PAGE_SIZE }, albumId, signal),
    getNextPageParam: (last, _pages, skip) =>
      last.reduce((count, group) => count + group.photos.length, 0) === PAGE_SIZE
        ? skip + PAGE_SIZE
        : undefined,
  });
}

export function useAlbums(groupBy: 'none' | 'year' = 'none') {
  return useInfiniteQuery({
    queryKey: ['albums', groupBy],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      api.albums({ groupBy, skip: pageParam, take: PAGE_SIZE }, signal),
    getNextPageParam: (last, _pages, skip) =>
      last.reduce((count, group) => count + group.albums.length, 0) === PAGE_SIZE
        ? skip + PAGE_SIZE
        : undefined,
  });
}

export function useLibraryMutation<T, V>(
  mutationFn: (value: V) => Promise<T>,
  onSuccess?: (value: T) => void,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async (value) => {
      await Promise.all(
        ['photos', 'photo', 'albums', 'album'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      onSuccess?.(value);
    },
  });
}
