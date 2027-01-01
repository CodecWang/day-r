import { z } from 'zod';

import { libraryStatsDtoSchema, photoActivityDtoSchema } from '@day-r/dto';

import { request, queryString, json } from './client';

export const changeLibrary = (input: { name: string; paths?: string[] } | { libraryId: number }) =>
  request(
    'name' in input ? '/libraries' : '/libraries/switch',
    z.object({ libraryId: z.number() }),
    json('POST', input),
  );

export const getLibraryStats = (timeZone: string | undefined, signal?: AbortSignal) =>
  request(`/photos/library-stats?${queryString({ timeZone })}`, libraryStatsDtoSchema, {
    signal,
  });

export const getPhotoActivity = (end: string, signal?: AbortSignal) =>
  request(`/photos/activity?end=${encodeURIComponent(end)}`, photoActivityDtoSchema, { signal });
