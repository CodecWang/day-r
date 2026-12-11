import { z } from 'zod';
import { idListSchema, idSchema, paginationDtoSchema, paginationSchema } from './common.js';
import { photoDtoSchema } from './photo.js';

const titleSchema = z.string().trim().min(1).max(64);

export const albumParamsSchema = z.strictObject({ albumId: idSchema });
export const albumListQuerySchema = paginationSchema
  .extend({
    groupBy: z.enum(['none', 'year']).default('none'),
  })
  .strict();
export const albumCreateBodySchema = z.strictObject({ title: titleSchema });
export const albumUpdateBodySchema = z
  .strictObject({
    title: titleSchema.optional(),
    pinned: z.boolean().optional(),
  })
  .refine((value) => value.title !== undefined || value.pinned !== undefined, {
    message: 'Provide title or pinned',
  });
export const albumDeleteBodySchema = z.strictObject({ albumIds: idListSchema });
export const albumPhotosBodySchema = z.strictObject({ photoIds: idListSchema });
export const albumCoverBodySchema = z.strictObject({
  photoId: idSchema.nullable(),
});

export const albumDtoSchema = z.strictObject({
  albumId: idSchema,
  title: titleSchema,
  coverId: idSchema.nullable(),
  pinned: z.boolean(),
});
export const albumSummaryDtoSchema = albumDtoSchema.extend({
  createdAt: z.iso.datetime(),
  photosCount: z.number().int().nonnegative(),
  cover: photoDtoSchema.nullable(),
});
export const albumGroupDtoSchema = z.strictObject({
  title: z.string(),
  albums: z.array(albumSummaryDtoSchema),
});
export const albumGroupsDtoSchema = z.array(albumGroupDtoSchema);
export const albumListDtoSchema = paginationDtoSchema.extend({ groups: albumGroupsDtoSchema });

export type AlbumDto = z.infer<typeof albumDtoSchema>;
export type AlbumSummaryDto = z.infer<typeof albumSummaryDtoSchema>;
export type AlbumGroupDto = z.infer<typeof albumGroupDtoSchema>;
export type AlbumListDto = z.infer<typeof albumListDtoSchema>;
export type AlbumListQuery = z.infer<typeof albumListQuerySchema>;
export type AlbumCreateBody = z.infer<typeof albumCreateBodySchema>;
export type AlbumUpdateBody = z.infer<typeof albumUpdateBodySchema>;
