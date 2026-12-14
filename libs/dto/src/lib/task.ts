import { z } from 'zod';

import { idSchema, paginationDtoSchema, paginationSchema } from './common.js';

export const taskTypeSchema = z.enum(['scan', 'upload', 'metadata-refresh', 'face-recognition']);

export const taskParamsSchema = z.strictObject({ taskId: idSchema });
export const taskAcceptedSchema = z.strictObject({ taskId: idSchema, jobId: idSchema });
export const taskDtoSchema = z.strictObject({
  taskId: idSchema,
  type: taskTypeSchema,
  status: z.enum(['pending', 'running', 'completed', 'partial', 'failed', 'cancelled']),
  total: z.number().int().nonnegative(),
  processed: z.number().int().nonnegative(),
  success: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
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
export const thumbnailQuerySchema = z.strictObject({
  type: z.enum(['sm', 'md', 'lg', 'xl']).default('md'),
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
  })
  .nullish();

export type TaskDto = z.infer<typeof taskDtoSchema>;
export type TaskAccepted = z.infer<typeof taskAcceptedSchema>;
export type TaskListQuery = z.infer<typeof taskListQuerySchema>;
