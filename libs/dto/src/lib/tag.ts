import { z } from 'zod';

import { idSchema, paginationDtoSchema, paginationSchema } from './common.js';

export const tagNameSchema = z
  .string()
  .transform((name) => name.normalize('NFC').trim())
  .pipe(z.string().min(1).max(64));
export const tagParamsSchema = z.strictObject({ tagId: idSchema });
export const tagWriteBodySchema = z.strictObject({ name: tagNameSchema });
export const tagDtoSchema = z.strictObject({
  tagId: idSchema,
  name: z.string().min(1).max(64),
  temporary: z.boolean().optional(),
});
const tagIdsQuerySchema = z
  .preprocess(
    (value) => (typeof value === 'string' ? [value] : value),
    z.array(idSchema).min(1).max(100),
  )
  .optional();
const tagNamesQuerySchema = z
  .preprocess(
    (value) => (typeof value === 'string' ? [value] : value),
    z.array(tagNameSchema).min(1).max(100),
  )
  .optional();
export const tagListQuerySchema = paginationSchema
  .extend({
    search: z.string().trim().max(64).optional(),
    albumId: idSchema.optional(),
    tagIds: tagIdsQuerySchema,
    tagNames: tagNamesQuerySchema,
    excludeTagIds: tagIdsQuerySchema,
  })
  .strict();
export const tagListDtoSchema = paginationDtoSchema.extend({
  tags: z.array(tagDtoSchema.extend({ photosCount: z.number().int().nonnegative() })),
});

export type TagDto = z.infer<typeof tagDtoSchema>;
export type TagListDto = z.infer<typeof tagListDtoSchema>;
export type TagListQuery = z.infer<typeof tagListQuerySchema>;
export type TagWriteBody = z.infer<typeof tagWriteBodySchema>;
