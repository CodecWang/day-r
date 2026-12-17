import { z } from 'zod';

import { idListSchema, idSchema, paginationDtoSchema, paginationSchema } from './common.js';

export const peopleQuerySchema = paginationSchema
  .extend({
    group: z.enum(['main', 'single', 'hidden', 'all']).default('all'),
    q: z.string().trim().max(255).optional(),
    personId: idSchema.optional(),
  })
  .strict();
export type PeopleQuery = z.infer<typeof peopleQuerySchema>;

export const faceModelSchema = z.enum(['standard', 'light', 'buffalo_m']);
export function requiresFaceReset(active: FaceModel | null, model: FaceModel) {
  return active !== null && (active === 'buffalo_m') !== (model === 'buffalo_m');
}
export const faceSchema = z.strictObject({
  faceId: idSchema,
  photoId: idSchema,
  personId: idSchema,
  name: z.string().nullable(),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});
export const personSchema = z.strictObject({
  personId: idSchema,
  name: z.string().nullable(),
  hidden: z.boolean(),
  count: z.number(),
  cover: faceSchema,
});
export const peoplePageSchema = paginationDtoSchema.extend({ people: z.array(personSchema) });
export const facesPageSchema = paginationDtoSchema.extend({ faces: z.array(faceSchema) });
export const faceSettingsSchema = z.strictObject({
  enabled: z.boolean(),
  model: faceModelSchema,
  installed: z.array(faceModelSchema),
  active: faceModelSchema.nullable(),
  error: z.string().nullable(),
  busy: z.boolean(),
  total: z.number(),
  processed: z.number(),
  failed: z.number(),
  empty: z.number(),
});
export const faceActionSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('enable'), model: faceModelSchema, download: z.boolean() }),
  z.strictObject({ action: z.enum(['disable', 'clear', 'retry', 'rebuild', 'uninstall']) }),
]);
export const personActionSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('rename'), name: z.string().trim().min(1).max(64) }),
  z.strictObject({ action: z.literal('hide'), hidden: z.boolean() }),
  z.strictObject({ action: z.literal('cover'), faceId: idSchema }),
  z.strictObject({ action: z.literal('merge'), targetId: idSchema }),
  z.strictObject({
    action: z.literal('move'),
    faceIds: idListSchema,
    targetId: idSchema.optional(),
  }),
]);
export type FaceModel = z.infer<typeof faceModelSchema>;
export type PersonDto = z.infer<typeof personSchema>;
export type FaceDto = z.infer<typeof faceSchema>;
export type FaceSettings = z.infer<typeof faceSettingsSchema>;
export type FaceAction = z.infer<typeof faceActionSchema>;
export type PersonAction = z.infer<typeof personActionSchema>;
