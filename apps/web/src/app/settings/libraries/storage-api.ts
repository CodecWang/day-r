import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';

import { request } from '@/lib/api';

const root = z.object({
  path: z.string(),
  displayPath: z.string(),
  writable: z.boolean(),
  available: z.boolean(),
  freeBytes: z.number().nullable(),
});
const locations = z.object({
  defaultRoot: z.string().nullable(),
  roots: z.array(root),
});
const endpoint = '/storage/locations';

export const locationsQuery = queryOptions({
  queryKey: ['storage', 'locations'],
  queryFn: ({ signal }) => request(endpoint, locations, { signal }),
  staleTime: 0,
});

export function canWrite(location: z.infer<typeof root>) {
  return location.available && location.writable && location.freeBytes !== 0;
}

export function updateStorage(path: string) {
  return request(endpoint, z.object({ ok: z.literal(true) }), {
    method: 'PUT',
    body: JSON.stringify({ path }),
  });
}
