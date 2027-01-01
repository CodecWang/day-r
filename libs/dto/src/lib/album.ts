import { z } from 'zod';

import { idListSchema, idSchema, paginationDtoSchema, paginationSchema } from './common.js';
import { photoDtoSchema, photoListDtoSchema } from './photo.js';

const titleSchema = z.string().trim().min(1).max(64);

export const albumParamsSchema = z.strictObject({ albumId: idSchema });
export const albumListQuerySchema = paginationSchema
  .extend({
    groupBy: z.enum(['none', 'year']).default('none'),
    sort: z.literal('pinned').optional(),
    scope: z.enum(['featured', 'pinned']).optional(),
  })
  .strict();
const albumDate = z.iso
  .date()
  .refine((date) => date >= '1000-01-01')
  .nullable();
export const albumDatesSchema = z.strictObject({ startDate: albumDate, endDate: albumDate });
const dates = albumDatesSchema.partial().shape;
function validDates({ startDate, endDate }: Partial<z.infer<typeof albumDatesSchema>>) {
  return !endDate || (!!startDate && startDate <= endDate);
}
export const albumCreateBodySchema = z
  .strictObject({ title: titleSchema, ...dates })
  .refine(validDates);
export const albumUpdateBodySchema = z
  .strictObject({
    title: titleSchema.optional(),
    pinned: z.boolean().optional(),
    featured: z.boolean().optional(),
    ...dates,
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined))
  .refine((value) => value.endDate === undefined || value.startDate !== undefined)
  .refine(validDates);
export const albumDeleteBodySchema = z.strictObject({ albumIds: idListSchema });
export const albumPhotosBodySchema = z.strictObject({ photoIds: idListSchema });
export const albumPhotoPickerDtoSchema = photoListDtoSchema.extend({
  memberCount: z.number().int().nonnegative().optional(),
  memberPhotoIds: z.array(idSchema).max(100),
});
export const maxAlbumPhotoChanges = 1000;
export const albumPhotosPatchBodySchema = z
  .strictObject({
    addPhotoIds: z.array(idSchema).max(maxAlbumPhotoChanges),
    removePhotoIds: z.array(idSchema).max(maxAlbumPhotoChanges),
  })
  .refine(
    ({ addPhotoIds, removePhotoIds }) => {
      const ids = [...addPhotoIds, ...removePhotoIds];
      return (
        ids.length > 0 && ids.length <= maxAlbumPhotoChanges && new Set(ids).size === ids.length
      );
    },
    {
      message: `Provide 1-${maxAlbumPhotoChanges} distinct photo IDs across additions and removals`,
    },
  );
export const albumPhotosPatchResultSchema = z.strictObject({
  added: z.number().int().nonnegative(),
  removed: z.number().int().nonnegative(),
});
export const albumCoverBodySchema = z.strictObject({
  photoId: idSchema.nullable(),
});

export const albumDtoSchema = z.strictObject({
  albumId: idSchema,
  title: titleSchema,
  coverId: idSchema.nullable(),
  pinned: z.boolean(),
  featured: z.boolean(),
  ...albumDatesSchema.shape,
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
export type AlbumPhotosPatchBody = z.infer<typeof albumPhotosPatchBodySchema>;
export type AlbumPhotosPatchResult = z.infer<typeof albumPhotosPatchResultSchema>;
