import { z } from 'zod';
import { idListSchema, idSchema, paginationDtoSchema, paginationSchema } from './common.js';

export const photoParamsSchema = z.strictObject({ photoId: idSchema });
export const photoListQuerySchema = paginationSchema
  .extend({
    timeline: z.enum(['none', 'year', 'month', 'day']).default('none'),
    orderBy: z.enum(['createdAt', 'birthTime']).default('birthTime'),
    order: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict();
export const photoDeleteBodySchema = z.strictObject({ photoIds: idListSchema });
export const photoTimelineQuerySchema = photoListQuerySchema.pick({ orderBy: true, order: true });
export const photoTimelineDtoSchema = z.array(
  z.strictObject({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    offset: z.number().int().nonnegative(),
  }),
);
export const PHOTO_DATE_TIME_ZONE = 'Asia/Shanghai';

export const thumbnailDtoSchema = z.strictObject({
  type: z.enum(['sm', 'md', 'lg', 'xl']),
  size: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  format: z.string(),
  version: z.string().regex(/^[a-f0-9]{16}$/),
});

export const photoDtoSchema = z.strictObject({
  photoId: idSchema,
  ratio: z.number().positive(),
  blurHash: z.string().max(32),
  birthTime: z.iso.datetime(),
  createdAt: z.iso.datetime().optional(),
  thumbnails: z.array(thumbnailDtoSchema),
});
export const photoGroupDtoSchema = z.strictObject({
  title: z.string(),
  photos: z.array(photoDtoSchema),
});
export const photoGroupsDtoSchema = z.array(photoGroupDtoSchema);
export const photoListDtoSchema = paginationDtoSchema.extend({ groups: photoGroupsDtoSchema });
export const photoDetailDtoSchema = photoDtoSchema.extend({
  modifiedTime: z.iso.datetime(),
  exif: z
    .strictObject({
      shotTime: z.iso.datetime().nullable(),
      cameraMake: z.string().nullable(),
      cameraModel: z.string().nullable(),
      iso: z.number().int().nullable(),
      gpsLatitude: z.number().nullable(),
      gpsLongitude: z.number().nullable(),
    })
    .nullable(),
});

export type ThumbnailDto = z.infer<typeof thumbnailDtoSchema>;
export type PhotoListQuery = z.infer<typeof photoListQuerySchema>;
export type PhotoTimelineQuery = z.infer<typeof photoTimelineQuerySchema>;
export type PhotoTimelineEntry = z.infer<typeof photoTimelineDtoSchema>[number];
export type PhotoDto = z.infer<typeof photoDtoSchema>;
export type PhotoGroupDto = z.infer<typeof photoGroupDtoSchema>;
export type PhotoListDto = z.infer<typeof photoListDtoSchema>;
export type PhotoDetailDto = z.infer<typeof photoDetailDtoSchema>;
