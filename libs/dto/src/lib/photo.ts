import { z } from 'zod';
import { idListSchema, idSchema, paginationDtoSchema, paginationSchema } from './common.js';

export const photoParamsSchema = z.strictObject({ photoId: idSchema });
function multiple<T extends z.ZodType<string>>(item: T) {
  return z.preprocess(
    (value) => typeof value === 'string' ? [value] : value,
    z.array(item).transform((values) => [...new Set(values)].sort()),
  ).optional();
}
const cameraName = z.string().min(1).max(50);
export const photoFilterOptionsDtoSchema = z.strictObject({
  cameras: z.array(z.strictObject({
    make: cameraName,
    models: z.array(cameraName),
  })),
});
const filterFields = z.strictObject({
  birthFrom: z.iso.date().optional(),
  birthTo: z.iso.date().optional(),
  orientation: multiple(z.enum(['landscape', 'portrait', 'square'])),
  cameraMake: multiple(cameraName),
  cameraModel: multiple(cameraName),
  isoMin: z.coerce.number().int().min(1).max(32767).optional(),
  isoMax: z.coerce.number().int().min(1).max(32767).optional(),
});
function validateFilterRanges(value: z.infer<typeof filterFields>, ctx: z.RefinementCtx) {
  for (const [from, to] of [
    ['birthFrom', 'birthTo'],
    ['isoMin', 'isoMax'],
  ] as const) {
    if (value[from] !== undefined && value[to] !== undefined && value[from] > value[to]) {
      ctx.addIssue({ code: 'custom', path: [to], message: 'End must not precede start' });
    }
  }
}
export const photoFiltersSchema = filterFields.superRefine(validateFilterRanges);
const photoSortFields = {
  orderBy: z.enum(['createdAt', 'birthTime']).default('birthTime'),
  order: z.enum(['asc', 'desc']).default('desc'),
} as const;
export const photoListQuerySchema = paginationSchema
  .extend({
    ...filterFields.shape,
    ...photoSortFields,
    timeline: z.enum(['none', 'year', 'month', 'day']).default('none'),
  })
  .strict()
  .superRefine(validateFilterRanges);
export const photoDeleteBodySchema = z.strictObject({ photoIds: idListSchema });
export const photoTimelineQuerySchema = filterFields
  .extend(photoSortFields)
  .superRefine(validateFilterRanges);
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
export type PhotoFilters = z.infer<typeof photoFiltersSchema>;
export type PhotoFilterOptionsDto = z.infer<typeof photoFilterOptionsDtoSchema>;
export type PhotoListQuery = z.infer<typeof photoListQuerySchema>;
export type PhotoTimelineQuery = z.infer<typeof photoTimelineQuerySchema>;
export type PhotoTimelineEntry = z.infer<typeof photoTimelineDtoSchema>[number];
export type PhotoDto = z.infer<typeof photoDtoSchema>;
export type PhotoGroupDto = z.infer<typeof photoGroupDtoSchema>;
export type PhotoListDto = z.infer<typeof photoListDtoSchema>;
export type PhotoDetailDto = z.infer<typeof photoDetailDtoSchema>;
