import { queryOptions, useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { z } from 'zod';

import { request } from '@/lib/api';

const guestRole = z.enum(['EDITOR', 'VIEWER']);
export type GuestRole = z.infer<typeof guestRole>;
const role = guestRole.or(z.literal('OWNER'));
const library = z.object({
  id: z.number(),
  name: z.string(),
  role,
  memberCount: z.number().default(1),
  memberInitials: z.array(z.string()).optional(),
  sources: z
    .array(z.object({ label: z.string(), managed: z.boolean(), enabled: z.boolean() }))
    .default([]),
});
export type Library = z.infer<typeof library>;
const libraries = z
  .object({ libraries: z.array(library), currentId: z.number() })
  .refine(
    ({ libraries, currentId }) => libraries.some(({ id }) => id === currentId),
    'Current library not found',
  );
const changed = z.object({ libraryId: z.number() });
const ok = z.object({ ok: z.literal(true) });
const deletionPreview = z.object({
  name: z.string(),
  photos: z.number(),
  albums: z.number(),
  members: z.number(),
  managed: z.boolean(),
  busy: z.boolean(),
});
const invitation = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/i), expiresAt: z.string() });
const members = z.object({
  userId: z.number(),
  members: z.array(z.object({ userId: z.number(), username: z.string(), role })),
  invitations: z.array(z.object({ id: z.string(), role: guestRole, expiresAt: z.string() })),
});

export const librariesQuery = queryOptions({
  queryKey: ['libraries'],
  queryFn: ({ signal }) => request('/libraries', libraries, { signal }),
});

export function useLibraries() {
  const t = useTranslations('libraries');
  return useQuery({
    ...librariesQuery,
    select: (data) => ({
      ...data,
      libraries: data.libraries.map((item) =>
        item.id === 1 && item.name === 'Default' ? { ...item, name: t('primary') } : item,
      ),
    }),
  });
}

export const membersQuery = (id: number) =>
  queryOptions({
    queryKey: ['library-members', id],
    queryFn: ({ signal }) => request('/libraries/members', members, { signal }),
  });

export function changeLibrary(input: { name: string; paths?: string[] } | { libraryId: number }) {
  return request('name' in input ? '/libraries' : '/libraries/switch', changed, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function renameLibrary(name: string) {
  return request('/libraries/current', ok, { method: 'PATCH', body: JSON.stringify({ name }) });
}

export function leaveLibrary() {
  return request('/libraries/leave', ok, { method: 'POST', body: '{}' });
}

export function transferLibrary(userId: number) {
  return request('/libraries/transfer', ok, { method: 'POST', body: JSON.stringify({ userId }) });
}

export function previewDeletion(signal: AbortSignal) {
  return request('/libraries/deletion-preview', deletionPreview, { signal });
}

export function deleteLibrary(name: string) {
  return request('/libraries/current', ok.extend({ cleanupPending: z.boolean().optional() }), {
    method: 'DELETE',
    body: JSON.stringify({ name }),
  });
}

export function updateMember(userId: number, role?: GuestRole) {
  return request(
    `/libraries/members/${userId}`,
    ok,
    role ? { method: 'PATCH', body: JSON.stringify({ role }) } : { method: 'DELETE' },
  );
}

export function invite(role: GuestRole) {
  return request('/libraries/invitations', invitation, {
    method: 'POST',
    body: JSON.stringify({ role }),
  });
}

export function revoke(id: string) {
  return request(`/libraries/invitations/${encodeURIComponent(id)}`, ok, { method: 'DELETE' });
}
