import { z } from 'zod';

import { request, json } from './client';

const sessionUserSchema = z.object({
  username: z.string(),
  role: z.enum(['OWNER', 'EDITOR', 'VIEWER']),
  systemAdmin: z.boolean(),
  managed: z.boolean().optional(),
  userId: z.int().positive().optional(),
  libraryId: z.int().positive().optional(),
});

const sessionSchema = z.union([
  z.object({ setupRequired: z.boolean(), user: z.null(), expiresAt: z.null() }),
  z.object({
    setupRequired: z.literal(false),
    user: sessionUserSchema,
    expiresAt: z.iso.datetime(),
  }),
  z.object({
    setupRequired: z.literal(false),
    user: z.null(),
    unassigned: z.string(),
    expiresAt: z.iso.datetime(),
  }),
]);

export type SessionUser = z.infer<typeof sessionUserSchema>;

export type Session = z.infer<typeof sessionSchema>;

export const getSession = (signal?: AbortSignal) =>
  request('/auth/session', sessionSchema, { signal, cache: 'no-store' });

export const getInvitation = (token: string) =>
  request(
    '/auth/invitation',
    z.object({
      name: z.string(),
      role: z.enum(['EDITOR', 'VIEWER']),
      primary: z.boolean().optional(),
    }),
    json('POST', { token }),
  );

export const registerAccount = (
  token: string,
  registration: { username: string; password: string },
) => request('/auth/join', sessionSchema, json('POST', { token, registration }));

export const acceptInvitation = (token: string) =>
  request('/auth/join', z.object({ libraryId: z.int().positive() }), json('POST', { token }));

export const signIn = (credentials: { username: string; password: string; code?: string }) =>
  request(
    credentials.code === undefined ? '/auth/login' : '/auth/setup',
    sessionSchema,
    json('POST', credentials),
  );

export const signOut = () =>
  request('/auth/logout', { parse: () => undefined }, { method: 'POST' });

export const updateUsername = (body: { currentPassword: string; newUsername: string }) =>
  request('/auth/change-username', sessionSchema, json('POST', body));

export const updatePassword = (body: { currentPassword: string; newPassword: string }) =>
  request('/auth/change-password', { parse: () => undefined }, json('POST', body));
