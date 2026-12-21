import { z } from 'zod';

import { idSchema, paginationDtoSchema, paginationSchema } from './common.js';

export const taskTypeSchema = z.enum([
  'scan',
  'upload',
  'preview',
  'face-recognition',
  'semantic-index',
  'metadata-refresh',
]);

export const taskParamsSchema = z.strictObject({ taskId: idSchema });
export const taskAcceptedSchema = z.strictObject({ taskId: idSchema, jobId: idSchema });
const taskErrorSchema = z.enum([
  'queue',
  'sourceChanged',
  'storage',
  'permission',
  'noSpace',
  'missing',
  'massRemoval',
  'image',
  'metadata',
  'preview',
  'animationLimit',
  'heicDecoder',
  'faces',
  'faceEngine',
  'semanticDownload',
  'semanticModel',
  'semanticIndex',
  'semanticPreview',
  'pathLength',
  'uploadConflict',
  'database',
]);
export type TaskErrorCode = z.infer<typeof taskErrorSchema>;
export const taskDtoSchema = z.strictObject({
  scanTrigger: z
    .enum(['manual', 'startup', 'scheduled', 'source-change', 'watch', 'retry'])
    .optional(),
  errorCode: taskErrorSchema.optional(),
  errorItem: z.string().max(255).optional(),
  taskId: idSchema,
  type: taskTypeSchema,
  status: z.enum(['pending', 'running', 'completed', 'partial', 'failed', 'cancelled']),
  total: z.number().int().nonnegative(),
  processed: z.number().int().nonnegative(),
  success: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  phase: z.string().nullable().default(null),
  unchanged: z.number().int().nonnegative().default(0),
  duplicates: z.number().int().nonnegative().default(0),
  updated: z.number().int().nonnegative().default(0),
  removed: z.number().int().nonnegative().default(0),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const taskListQuerySchema = paginationSchema.extend({
  type: taskTypeSchema.optional(),
});
export const taskListDtoSchema = paginationDtoSchema.extend({
  tasks: z.array(taskDtoSchema),
});
export const taskActivityDtoSchema = z.strictObject({
  tasks: z.array(taskDtoSchema),
  finished: z.array(taskDtoSchema),
  completionCursor: z.iso.datetime(),
});
export const taskActivityQuerySchema = z.strictObject({
  since: z.iso.datetime().optional(),
});
export const uploadFieldsSchema = z.strictObject({
  targetDir: z.string().min(1),
  albumIds: z.array(idSchema).max(1000).default([]),
});
export const uploadPreflightSchema = uploadFieldsSchema.pick({ targetDir: true }).extend({
  names: z.array(z.string().min(1).max(1024)).min(1).max(10),
});
export const uploadConflictsSchema = z.strictObject({
  conflicts: z.array(z.int().min(0).max(9)).max(10),
});
export const thumbnailQuerySchema = z.strictObject({
  type: z.enum(['sm', 'md', 'lg', 'xl', 'an']).default('md'),
  v: z
    .string()
    .regex(/^[a-f0-9]{16}$/)
    .optional(),
});
export const photoDirectoriesSchema = z.array(z.string().min(1)).min(1).max(100);
export const scanBodySchema = z
  .strictObject({
    photoDirs: photoDirectoriesSchema.optional(),
    confirmEmpty: z.boolean().optional(),
    deep: z.boolean().optional(),
  })
  .nullish();
export const maintenanceBodySchema = z.strictObject({ force: z.boolean().optional() }).nullish();

export type TaskDto = z.infer<typeof taskDtoSchema>;
export type TaskAccepted = z.infer<typeof taskAcceptedSchema>;
export type TaskListQuery = z.infer<typeof taskListQuerySchema>;
