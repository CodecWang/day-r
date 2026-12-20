import { isAbsolute } from 'node:path';

import { z } from 'zod';

import { idSchema, sourceVersionsSchema } from '@day-r/dto';
export type { TaskErrorCode } from '@day-r/dto';
export { MAX_STORAGE_PATH_BYTES } from '@day-r/dto';

const absolutePath = z.string().min(1).refine(isAbsolute, 'An absolute path is required');
const sourceVersions = sourceVersionsSchema.min(1);
export const libraryIdSchema = z.int32().positive();
export const ingestionJobSchema = z.discriminatedUnion('type', [
  z.strictObject({
    libraryId: libraryIdSchema,
    type: z.literal('preview'),
    sourceVersions,
    taskId: idSchema,
    photoDirs: z.array(absolutePath).min(1),
    force: z.boolean().optional(),
  }),
  z.strictObject({
    libraryId: libraryIdSchema,
    type: z.literal('metadata-refresh'),
    force: z.boolean().optional(),
    sourceVersions,
    taskId: idSchema,
    photoDirs: z.array(absolutePath).min(1),
  }),
  z.strictObject({
    libraryId: libraryIdSchema,
    type: z.literal('scan'),
    sourceVersions,
    taskId: idSchema,
    photoDirs: z.array(absolutePath).min(1),
    confirmEmpty: z.boolean().optional(),
    automatic: z.boolean().optional(),
    deep: z.boolean().optional(),
  }),
  z.strictObject({
    libraryId: libraryIdSchema,
    type: z.literal('upload'),
    sourceVersions,
    taskId: idSchema,
    targetDir: absolutePath,
    files: z
      .array(z.strictObject({ name: z.string().min(1), path: idSchema }))
      .min(1)
      .max(10),
    albumIds: z.array(idSchema).max(1000),
  }),
]);

export type IngestionJob = z.infer<typeof ingestionJobSchema>;
export interface IngestionResult {
  total: number;
  processed: number;
  success: number;
  failed: number;
  skipped: number;
}
export interface JobContext {
  attempt: number;
  maxAttempts: number;
  progress(value: IngestionResult): Promise<void>;
}
export interface QueueConfig {
  redisUrl: string;
}
export interface IngestionQueue {
  add(data: IngestionJob): Promise<{ jobId: string }>;
  ready(): Promise<void>;
  close(): Promise<void>;
}
