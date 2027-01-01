import { z } from 'zod';

export const idSchema = z.string().regex(/^[A-Za-z0-9_-]{8}$/);
export const maxBatchIds = 1000;
export const idListSchema = z.array(idSchema).min(1).max(maxBatchIds);
export const paginationSchema = z.object({
  skip: z.coerce.number().int().min(0).default(0),
  take: z.coerce.number().int().min(1).max(100).default(50),
});
export const paginationDtoSchema = z.strictObject({
  total: z.number().int().nonnegative(),
  skip: z.number().int().nonnegative(),
  take: z.number().int().min(1).max(100),
});
export const batchResultSchema = z.strictObject({
  count: z.number().int().nonnegative(),
});
export const errorResponseSchema = z.strictObject({
  error: z.strictObject({
    code: z.string(),
    message: z.string(),
  }),
});

export type BatchResult = z.infer<typeof batchResultSchema>;
export type PaginationDto = z.infer<typeof paginationDtoSchema>;
