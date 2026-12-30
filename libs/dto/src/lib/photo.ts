import { z } from 'zod';

import { idListSchema, idSchema, paginationDtoSchema, paginationSchema } from './common.js';
import { faceSchema, personSchema } from './people.js';
import { tagDtoSchema } from './tag.js';

export const ratingSchema = z.number().int().min(1).max(5).nullable();
export const ratingFilterSchema = z.enum(['unrated', '1', '2', '3', '4', '5']);
const tagIdsSchema = z
  .array(idSchema)
  .min(1)
  .max(100)
  .transform((ids) => [...new Set(ids)].sort());
export const tagChangesSchema = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('add'), tagIds: tagIdsSchema }),
  z.strictObject({ operation: z.literal('remove'), tagIds: tagIdsSchema }),
  z.strictObject({ operation: z.literal('replace'), tagIds: tagIdsSchema }),
  z.strictObject({ operation: z.literal('clear') }),
]);
const attributeFields = z.strictObject({
  favorite: z.boolean().optional(),
  rating: ratingSchema.optional(),
  tags: tagChangesSchema.optional(),
});
const hasAttributeChanges = (value: z.infer<typeof attributeFields>) =>
  value.favorite !== undefined || value.rating !== undefined || value.tags !== undefined;
export const photoAttributesBodySchema = attributeFields.refine(hasAttributeChanges, {
  message: 'At least one attribute must be supplied',
});
export const photoAttributesBatchBodySchema = attributeFields
  .extend({
    photoIds: idListSchema.transform((ids) => [...new Set(ids)].sort()),
  })
  .refine(hasAttributeChanges, { message: 'At least one attribute must be supplied' });
export const photoAttributesDtoSchema = z.strictObject({
  photoId: idSchema,
  favorite: z.boolean().default(false),
  rating: ratingSchema,
  tags: z.array(tagDtoSchema),
});

export const photoParamsSchema = z.strictObject({ photoId: idSchema });
export const placeSchema = z.strictObject({
  country: z.string().optional(),
  province: z.string(),
  city: z.string(),
  district: z.string().optional(),
});
export type PlaceDto = z.infer<typeof placeSchema>;
export const mapPointsDtoSchema = z.strictObject({
  total: z.number().int().nonnegative(),
  placesEnabled: z.boolean().optional(),
  points: z.array(
    z.strictObject({
      photoId: idSchema,
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      place: placeSchema.optional(),
      rating: ratingSchema,
    }),
  ),
});

function multiple<T extends z.ZodType<string>>(item: T) {
  return z
    .preprocess(
      (value) => (typeof value === 'string' ? [value] : value),
      z.array(item).transform((values) => [...new Set(values)].sort()),
    )
    .optional();
}
const cameraName = z.string().min(1).max(50);
const positiveNumber = z.coerce.number().positive();
const exposureTimeFilter = z.preprocess((value) => {
  if (typeof value !== 'string') return value;
  const fraction = /^1\s*\/\s*(\d+(?:\.\d+)?)$/.exec(value.trim());
  return fraction ? 1 / Number(fraction[1]) : value;
}, positiveNumber);
export const photoFilterOptionsDtoSchema = z.strictObject({
  iso: z.array(z.number().int().min(1).max(32767)),
  exposureTime: z.array(z.number().positive()),
  fNumber: z.array(z.number().positive()),
  cameras: z.array(
    z.strictObject({
      make: cameraName,
      models: z.array(cameraName),
    }),
  ),
});
export const PHOTO_SEARCH_MAX_LENGTH = 255;
const filterFields = z.strictObject({
  region: z.string().max(PHOTO_SEARCH_MAX_LENGTH).regex(/\S/).optional(),
  timelineFrom: z.iso.date().optional(),
  timelineTo: z.iso.date().optional(),
  orientation: multiple(z.enum(['landscape', 'portrait', 'square'])),
  cameraMake: multiple(cameraName),
  cameraModel: multiple(cameraName),
  isoMin: z.coerce.number().int().min(1).max(32767).optional(),
  isoMax: z.coerce.number().int().min(1).max(32767).optional(),
  exposureTimeMin: exposureTimeFilter.optional(),
  exposureTimeMax: exposureTimeFilter.optional(),
  fNumberMin: positiveNumber.optional(),
  fNumberMax: positiveNumber.optional(),
  favorite: z.enum(['true', 'false']).optional(),
  rating: multiple(ratingFilterSchema),
  tagIds: multiple(idSchema).refine((ids) => !ids || ids.length <= 100),
  personIds: multiple(idSchema).refine((ids) => !ids || (ids.length > 0 && ids.length <= 100)),
  tagMatch: z.enum(['any', 'all']).optional(),
  untagged: z.literal('true').optional(),
});
function validateFilterRanges(value: z.infer<typeof filterFields>, ctx: z.RefinementCtx) {
  if (value.untagged && value.tagIds?.length) {
    ctx.addIssue({ code: 'custom', path: ['tagIds'], message: 'Cannot combine tags and untagged' });
  }
  if (value.tagMatch && !value.tagIds?.length) {
    ctx.addIssue({
      code: 'custom',
      path: ['tagMatch'],
      message: 'Select tags before a match mode',
    });
  }
  for (const [from, to] of [
    ['timelineFrom', 'timelineTo'],
    ['isoMin', 'isoMax'],
    ['exposureTimeMin', 'exposureTimeMax'],
    ['fNumberMin', 'fNumberMax'],
  ] as const) {
    if (value[from] !== undefined && value[to] !== undefined && value[from] > value[to]) {
      ctx.addIssue({ code: 'custom', path: [to], message: 'End must not precede start' });
    }
  }
}
export const photoFiltersSchema = filterFields.superRefine(validateFilterRanges);
export const mapQuerySchema = filterFields
  .extend({ albumId: idSchema.optional() })
  .superRefine(validateFilterRanges);
export type MapQuery = z.infer<typeof mapQuerySchema>;
export const photoSearchTermSchema = z
  .string()
  .transform((term) => term.trim().normalize('NFC'))
  .pipe(z.string().min(1).max(PHOTO_SEARCH_MAX_LENGTH));
export const photoSearchQuerySchema = z.strictObject({
  q: photoSearchTermSchema.optional(),
});
export const photoSuggestionsQuerySchema = z.strictObject({ q: photoSearchTermSchema });
export const semanticQuerySchema = z.strictObject({
  q: z.string().min(1).max(PHOTO_SEARCH_MAX_LENGTH).optional(),
  place: z.string().min(1).max(PHOTO_SEARCH_MAX_LENGTH).optional(),
  timelineFrom: filterFields.shape.timelineFrom,
  timelineTo: filterFields.shape.timelineTo,
  personIds: z.array(idSchema).min(1).max(100).optional(),
  rating: z
    .array(z.enum(['1', '2', '3', '4', '5']))
    .length(1)
    .optional(),
  ratingComparison: z.enum(['gte', 'eq', 'lte']).optional(),
});
export type SemanticQuery = z.infer<typeof semanticQuerySchema>;
export const SEMANTIC_MODEL_BYTES = 308418015;
export const semanticActionSchema = z.enum([
  'download',
  'enable',
  'disable',
  'pause',
  'resume',
  'retry',
  'reset',
]);
export const semanticSettingsSchema = z.strictObject({ action: semanticActionSchema });
export const semanticStatusSchema = z.strictObject({
  installed: z.boolean().optional(),
  records: z.int().nonnegative().optional(),
  downloadBytes: z.int().min(0).max(SEMANTIC_MODEL_BYTES).optional(),
  enabled: z.boolean(),
  paused: z.boolean(),
  total: z.int().nonnegative(),
  indexed: z.int().nonnegative(),
  failed: z.int().nonnegative(),
  error: z.enum(['model', 'index', 'download']).nullable(),
});
export type SemanticAction = z.infer<typeof semanticActionSchema>;
export type SemanticStatus = z.infer<typeof semanticStatusSchema>;
export const photoSuggestionsDtoSchema = z.strictObject({
  people: z.array(personSchema).max(3).optional(),
  tags: z.array(tagDtoSchema).max(3),
  albums: z.array(z.strictObject({ albumId: idSchema, title: z.string() })).max(3),
});
const photoSortFields = {
  timeZone: z
    .string()
    .min(1)
    .max(100)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: value });
        return true;
      } catch (error) {
        if (error instanceof RangeError) return false;
        throw error;
      }
    }, 'Invalid time zone')
    .optional(),
  orderBy: z.enum(['createdAt', 'timelineAt']).default('timelineAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
} as const;
const scopeFields = {
  scopeTagId: idSchema.optional(),
  scopePersonId: idSchema.optional(),
};
export type PhotoConditions = PhotoFilters &
  PhotoSearchQuery &
  Pick<PhotoListQuery, keyof typeof scopeFields>;
const boundary = z.tuple([z.enum(['after', 'before']), z.iso.datetime({ precision: 3 }), idSchema]);
export function photoBoundary(value: string) {
  return boundary.parse(value.split('|'));
}
const cursor = z
  .string()
  .max(48)
  .refine((value) => boundary.safeParse(value.split('|')).success);
export const photoListQuerySchema = paginationSchema
  .extend({
    cursor: z.union([z.literal('start'), cursor]).optional(),
    ...scopeFields,
    ...filterFields.shape,
    ...photoSearchQuerySchema.shape,
    ...photoSortFields,
    mode: z.enum(['semantic', 'hybrid']).optional(),
    broader: z.literal('true').optional(),
    place: photoSearchTermSchema.optional(),
    timeline: z.enum(['none', 'year', 'month', 'day']).default('none'),
  })
  .strict()
  .refine((query) => !query.cursor || !(query.mode && query.q), 'Ranked searches use offsets')
  .superRefine(validateFilterRanges)
  .refine((query) => !query.broader || (!!query.mode && !!query.q), {
    message: 'Broader matches require a visual description',
  })
  .refine(
    (query) =>
      query.mode
        ? !!(
            query.q ||
            query.place ||
            query.timelineFrom ||
            query.timelineTo ||
            query.personIds?.length ||
            query.favorite ||
            query.rating?.length
          )
        : !query.place,
    {
      message: 'Semantic search requires text or conditions; place is only valid in semantic mode',
    },
  );
export const photoDeleteBodySchema = z.strictObject({ photoIds: idListSchema });
export const libraryStatsQuerySchema = z.strictObject({ timeZone: photoSortFields.timeZone });
export const libraryStatsDtoSchema = z.strictObject({
  photos: z.int().nonnegative(),
  addedThisMonth: z.int().nonnegative(),
  albums: z.int().nonnegative(),
  inAlbums: z.int().nonnegative(),
  favorites: z.int().nonnegative(),
  people: z.int().nonnegative(),
  namedPeople: z.int().nonnegative(),
  cameras: z.array(
    z.strictObject({
      make: cameraName.nullable(),
      model: cameraName,
      count: z.int().positive(),
    }),
  ),
});
export const photoActivityQuerySchema = z.strictObject({
  end: z.iso.date().refine((date) => date >= '1000-01-01'),
});
export const photoActivityDtoSchema = z
  .array(
    z.strictObject({
      day: z.iso.date(),
      count: z.int().positive(),
    }),
  )
  .max(365);
export const photoTimelineQuerySchema = filterFields
  .extend({ ...scopeFields, ...photoSortFields, ...photoSearchQuerySchema.shape })
  .superRefine(validateFilterRanges);
export const photoTimelineDtoSchema = z.array(
  z.strictObject({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    offset: z.number().int().nonnegative(),
  }),
);

export const thumbnailDtoSchema = z.strictObject({
  type: z.enum(['sm', 'md', 'lg', 'xl']),
  size: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  format: z.literal('avif'),
  version: z.string().regex(/^[a-f0-9]{16}$/),
});

export const animationDtoSchema = thumbnailDtoSchema.extend({
  type: z.literal('an'),
  format: z.enum(['gif', 'webp']),
});

export const photoDtoSchema = z.strictObject({
  photoId: idSchema,
  favorite: z.boolean().optional(),
  ratio: z.number().positive(),
  blurHash: z.string().max(32),
  timelineAt: z.iso.datetime(),
  createdAt: z.iso.datetime().optional(),
  thumbnails: z.array(thumbnailDtoSchema),
  animation: animationDtoSchema.optional(),
});
export const photoGroupDtoSchema = z.strictObject({
  title: z.string(),
  photos: z.array(photoDtoSchema),
});
export const photoGroupsDtoSchema = z.array(photoGroupDtoSchema);
export const photoListDtoSchema = paginationDtoSchema.extend({
  total: paginationDtoSchema.shape.total.optional(),
  nextCursor: cursor.nullable().optional(),
  previousCursor: cursor.nullable().optional(),
  groups: photoGroupsDtoSchema,
  broaderTotal: z.int().nonnegative().optional(),
  visualUnavailable: z.literal(true).optional(),
});
export const photoDetailDtoSchema = photoDtoSchema.extend({
  favorite: z.boolean().default(false),
  place: placeSchema.optional(),
  people: z.array(faceSchema).optional(),
  files: z.array(
    z.strictObject({
      name: z.string().min(1),
      directory: z.string().nullable(),
      sourceNumber: z.number().int().positive().nullable(),
      sourceLabel: z.string().nullable(),
      fullPath: z.string().min(1).nullable(),
    }),
  ),
  fileSize: z.number().int().nonnegative().nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  rating: ratingSchema,
  tags: z.array(tagDtoSchema),
  modifiedTime: z.iso.datetime(),
  timelineLocal: z.iso.datetime({ local: true, precision: 0 }).length(19),
  exif: z
    .strictObject({
      shotTime: z.iso.datetime().nullable(),
      shotOffsetMinutes: z.number().int().min(-1439).max(1439).nullable(),
      captureTimeSource: z.enum(['exif', 'xmp', 'c2pa', 'digitized', 'gps', 'modified']).optional(),
      cameraMake: z.string().nullable(),
      cameraModel: z.string().nullable(),
      iso: z.number().int().nullable(),
      exposureTime: z.number().positive().nullable(),
      fNumber: z.number().positive().nullable(),
      gpsLatitude: z.number().nullable(),
      gpsLongitude: z.number().nullable(),
    })
    .nullable(),
});

export type ThumbnailDto = z.infer<typeof thumbnailDtoSchema>;
export type AnimationDto = z.infer<typeof animationDtoSchema>;
export type PhotoFilters = z.infer<typeof photoFiltersSchema>;
export type PhotoSearchQuery = z.infer<typeof photoSearchQuerySchema>;
export type PhotoSuggestionsDto = z.infer<typeof photoSuggestionsDtoSchema>;
export type PhotoFilterOptionsDto = z.infer<typeof photoFilterOptionsDtoSchema>;
export type PhotoListQuery = z.infer<typeof photoListQuerySchema>;
export type PhotoTimelineQuery = z.infer<typeof photoTimelineQuerySchema>;
export type PhotoTimelineEntry = z.infer<typeof photoTimelineDtoSchema>[number];
export type PhotoDto = z.infer<typeof photoDtoSchema>;
export type PhotoGroupDto = z.infer<typeof photoGroupDtoSchema>;
export type PhotoListDto = z.infer<typeof photoListDtoSchema>;
export type PhotoDetailDto = z.infer<typeof photoDetailDtoSchema>;
export type Rating = z.infer<typeof ratingSchema>;
export type MapPointsDto = z.infer<typeof mapPointsDtoSchema>;
export type PhotoAttributesBody = z.infer<typeof photoAttributesBodySchema>;
export type PhotoAttributesBatchBody = z.infer<typeof photoAttributesBatchBodySchema>;
export type PhotoAttributesDto = z.infer<typeof photoAttributesDtoSchema>;
export type TagChanges = z.infer<typeof tagChangesSchema>;
