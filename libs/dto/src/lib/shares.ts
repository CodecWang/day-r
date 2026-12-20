import { z } from 'zod';

import { idSchema } from './common.js';

export const shareCreateSchema = z.union([
  z.strictObject({
    username: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9_.]{3,32}$/),
  }),
  z.strictObject({ days: z.number().int().min(1).max(30) }),
]);
export type ShareCreate = z.infer<typeof shareCreateSchema>;

export const shareTokenSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export const shareCreatedSchema = z.strictObject({
  id: z.uuid(),
  token: shareTokenSchema.shape.token.optional(),
});
export const shareListSchema = z.array(
  z.strictObject({
    id: z.uuid(),
    username: z.string().nullable(),
    expiresAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  }),
);
export const sharedAlbumsSchema = z.array(z.strictObject({ id: z.uuid(), title: z.string() }));
export const sharedGallerySchema = z.strictObject({
  title: z.string(),
  photos: z.array(idSchema),
});
