import { queryOptions } from '@tanstack/react-query';

import type { PhotoConditions } from '@day-r/dto';

import { getPhoto } from './api/photos';
import { getContentSources } from './api/storage';

// Lists, timelines and maps have different key shapes but share these filter dependencies.
export function photoDependencies(filters: PhotoConditions) {
  return {
    favoriteFilter: filters.favorite !== undefined,
    ratingFilter: !!filters.rating?.length,
    tagFilter: !!(filters.tagIds?.length || filters.scopeTagId || filters.untagged || filters.q),
  };
}

export function photoQuery(id: string, trash = false) {
  return queryOptions({
    queryKey: [trash ? 'trash-photo' : 'photo', id],
    queryFn: ({ signal }) => getPhoto(id, signal),
  });
}

export const contentSourcesQuery = queryOptions({
  queryKey: ['content-sources'],
  queryFn: getContentSources,
});
