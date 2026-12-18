import { z } from 'zod';

import { batchResultSchema, idSchema, paginationSchema } from './common.js';
import { sourceVersionsSchema } from './content-sources.js';
import { photoDeleteBodySchema, photoDtoSchema } from './photo.js';

const fileId = z.int().positive();
const fileIds = z.array(fileId).max(1000);

export const trashListSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      photoId: idSchema,
      fileName: z.string(),
      trashedAt: z.iso.datetime(),
      available: z.boolean(),
      photo: photoDtoSchema,
    }),
  ),
});
export const deletionPreviewSchema = z.strictObject({
  files: z.array(
    z.strictObject({
      id: fileId,
      photoId: idSchema,
      path: z.string(),
      reason: z.string().nullable(),
      sourceId: z.int().positive(),
      revision: z.int().positive(),
    }),
  ),
});
export const deletionRequestSchema = photoDeleteBodySchema.extend({
  deleteFileIds: fileIds,
  sourceVersions: sourceVersionsSchema,
});
const count = z.int().nonnegative();
export const emptyTrashOptionsSchema = z.strictObject({ deleteFiles: z.boolean() });
export const emptyTrashRequestSchema = emptyTrashOptionsSchema.extend({
  snapshot: z.string().regex(/^[a-f0-9]{64}$/),
});
export const emptyTrashPreviewSchema = emptyTrashRequestSchema.extend({
  count,
  eligible: count,
  skipped: count,
});
export type EmptyTrashRequest = z.infer<typeof emptyTrashRequestSchema>;
export const storageSummarySchema = z.strictObject({
  files: count,
  bytes: count,
  duplicateFiles: count,
  duplicateBytes: count,
  reclaimableBytes: count,
});
export const duplicatesQuerySchema = paginationSchema.extend({
  sourceId: z.coerce.number().int().positive().optional(),
});
export type DuplicatesQuery = z.infer<typeof duplicatesQuerySchema>;
export const duplicatesPageSchema = z.strictObject({
  hasMore: z.boolean(),
  items: z.array(
    z.strictObject({
      photo: photoDtoSchema,
      bytes: count.nullable(),
      files: deletionPreviewSchema.shape.files,
    }),
  ),
});
export const deletionResultSchema = batchResultSchema.extend({ taskId: z.uuid().nullable() });
export const deletionRetrySchema = z.strictObject({ taskId: z.uuid(), fileIds: fileIds.min(1) });
export const deletionHistorySchema = z.strictObject({
  items: z.array(
    z.strictObject({
      taskId: z.uuid(),
      files: z.array(
        z.strictObject({
          id: fileId,
          path: z.string(),
          status: z.enum(['pending', 'deleted', 'failed']),
          error: z.string().nullable(),
        }),
      ),
    }),
  ),
});

export type TrashList = z.infer<typeof trashListSchema>;
export type DeletionPreview = z.infer<typeof deletionPreviewSchema>;
export type DeletionRequest = z.infer<typeof deletionRequestSchema>;
export type DeletionResult = z.infer<typeof deletionResultSchema>;
export type DeletionHistory = z.infer<typeof deletionHistorySchema>;
