import type { InfiniteData, QueryClient, QueryKey, QueryState } from '@tanstack/react-query';

import type { PhotoAttributesBody, PhotoListDto } from '@day-r/dto';

import { photoQuery } from './queries';

export function invalidateLibraryQueries(client: QueryClient) {
  return Promise.all(
    ['photos', 'photo', 'albums', 'album', 'tags', 'people', 'face-settings', 'trash'].map((key) =>
      client.invalidateQueries({ queryKey: [key] }),
    ),
  );
}

export function invalidateAlbum(
  client: QueryClient,
  albumId: string,
  change: 'presentation' | 'create' | 'edit' | 'delete' | 'membership',
) {
  const keys: QueryKey[] = [['albums'], ['album', albumId]];
  if (change === 'create' || change === 'delete' || change === 'membership') {
    keys.push(['photos', 'library-stats']);
  }
  if (change === 'create' || change === 'delete' || change === 'edit') {
    keys.push(['photos', 'search-suggestions']);
  }
  if (change === 'membership' || change === 'delete') {
    keys.push(
      ['photos', albumId],
      ['photos', 'timeline', albumId],
      ['photos', 'filter-options', albumId],
      ['photos', 'map', { albumId }],
      ['tags', 'list', albumId],
    );
  }
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

function canPatch(state: QueryState) {
  return state.fetchStatus === 'idle' && state.status === 'success' && !state.isInvalidated;
}

function updateFavoriteMarkers(client: QueryClient, ids: Set<string>, favorite: boolean) {
  const lists = client.getQueriesData<InfiniteData<PhotoListDto>>({
    queryKey: ['photos'],
    predicate: ({ meta, state }) => !!meta?.photoList && !meta.favoriteFilter && canPatch(state),
  });
  for (const [key, data] of lists) {
    if (!data) continue;
    let changed = false;
    const pages = data.pages.map((page) => {
      const groups = page.groups.map((group) => {
        if (!group.photos.some((photo) => ids.has(photo.photoId) && photo.favorite !== favorite)) {
          return group;
        }
        changed = true;
        return {
          ...group,
          photos: group.photos.map((photo) =>
            ids.has(photo.photoId) ? { ...photo, favorite } : photo,
          ),
        };
      });
      return groups.some((group, index) => group !== page.groups[index])
        ? { ...page, groups }
        : page;
    });
    // A local marker change must not extend the freshness of the rest of the list.
    if (changed)
      client.setQueryData(
        key,
        { ...data, pages },
        {
          updatedAt: client.getQueryState(key)?.dataUpdatedAt,
        },
      );
  }
}

export function invalidatePhotoAttributes(
  client: QueryClient,
  photoIds: string[],
  { favorite, rating, tags }: PhotoAttributesBody,
) {
  const ids = new Set(photoIds);
  if (favorite !== undefined) updateFavoriteMarkers(client, ids, favorite);
  return client.invalidateQueries({
    predicate: ({ queryKey: [resource, key], meta, state }) => {
      if (resource === 'photo') return typeof key === 'string' && ids.has(key);
      if (resource === 'tags') return !!tags;
      if (resource !== 'photos') return false;
      if (tags && (meta?.tagFilter || key === 'search-suggestions')) return true;
      if (rating !== undefined && (meta?.ratingFilter || key === 'map')) return true;
      if (favorite === undefined) return false;
      return (
        key === 'library-stats' || !!meta?.favoriteFilter || (!!meta?.photoList && !canPatch(state))
      );
    },
  });
}

export function invalidateTag(client: QueryClient, tagId: string) {
  return client.invalidateQueries({
    predicate: ({ queryKey: [resource, key], meta, state }) => {
      if (resource === 'tags') return true;
      if (resource === 'photos') return key === 'search-suggestions' || !!meta?.tagFilter;
      if (resource !== 'photo' || typeof key !== 'string') return false;
      const photo = client.getQueryData(photoQuery(key).queryKey);
      return state.fetchStatus !== 'idle' || !!photo?.tags.some((tag) => tag.tagId === tagId);
    },
  });
}
