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
      pending: z.boolean().optional(),
      photo: photoDtoSchema,
    }),
  ),
});
export const deletionPreviewSchema = z.strictObject({
  retainedCopy: z.boolean().optional(),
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
export const emptyTrashOptionsSchema = z.strictObject({});
export const emptyTrashRequestSchema = z.strictObject({
  snapshot: z.string().regex(/^[a-f0-9]{64}$/),
});
export const purgeTrashRequestSchema = photoDeleteBodySchema.extend(emptyTrashRequestSchema.shape);
export const emptyTrashPreviewSchema = emptyTrashRequestSchema.extend({
  restricted: z.boolean().optional(),
  count,
  eligible: count,
  skipped: count,
  orphaned: count,
});
export type EmptyTrashRequest = z.infer<typeof emptyTrashRequestSchema>;
export const storageSummarySchema = z.strictObject({
  files: count,
  bytes: count,
  duplicateFiles: count,
  duplicateBytes: count,
  movableBytes: count,
  previews: z.strictObject({
    libraryLogicalBytes: count,
    installationLogicalBytes: count,
    installationIndexedBytes: count,
    installationSavedBytes: count,
  }),
});
export const duplicatesQuerySchema = paginationSchema;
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
export const deletionTaskParamsSchema = z.strictObject({ taskId: z.uuid() });
export const deletionProgressSchema = z.strictObject({ pending: count, failed: count });
export const deletionRetrySchema = z.strictObject({ taskId: z.uuid(), fileIds: fileIds.min(1) });
export const deletionHistorySchema = z.strictObject({
  items: z.array(
    z.strictObject({
      taskId: z.uuid(),
      files: z.array(
        z.strictObject({
          id: fileId,
          path: z.string(),
          status: z.enum(['pending', 'moved', 'deleted', 'failed']),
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
