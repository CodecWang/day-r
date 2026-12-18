import { z } from 'zod';

import { idListSchema, idSchema } from './common.js';

export const maxDownloadPhotos = 100;
export const maxDownloadBytes = 1024 ** 3;

export const prepareDownloadSchema = z.strictObject({
  photoIds: idListSchema.min(2).refine((ids) => new Set(ids).size === ids.length),
  albumId: idSchema.optional(),
  timestamp: z.string().regex(/^\d{8}-\d{6}$/),
});

export const downloadParamsSchema = z.strictObject({ downloadId: z.uuid() });
export const preparedDownloadSchema = z.strictObject({
  downloadId: z.uuid(),
  filename: z.string(),
  available: z.int().nonnegative(),
  unavailable: z.int().nonnegative(),
  totalBytes: z.int().nonnegative(),
  expiresAt: z.iso.datetime(),
});

export type PrepareDownloadInput = z.infer<typeof prepareDownloadSchema>;
export type PreparedDownload = z.infer<typeof preparedDownloadSchema>;
