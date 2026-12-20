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
  retained: z.array(z.object({ id: z.number(), name: z.string(), path: z.string() })),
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

export async function updateStorage(input: { path: string } | { id: number }) {
  const body = JSON.stringify(input);
  if ('path' in input) {
    return request(endpoint, z.object({ ok: z.literal(true) }), { method: 'PUT', body });
  }
  return request(`${endpoint}/restore`, z.object({ libraryId: z.number() }), {
    method: 'POST',
    body,
  });
}
