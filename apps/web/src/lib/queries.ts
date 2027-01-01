import { queryOptions } from '@tanstack/react-query';

import { getPhoto } from './api/photos';
import { getContentSources } from './api/storage';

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
