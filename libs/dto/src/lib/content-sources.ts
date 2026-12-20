import { z } from 'zod';

// Leave room for the other key fields and tuple overhead on 8 KiB B-tree pages.
export const MAX_STORAGE_PATH_BYTES = 2048;
const indexedPath = z
  .string()
  .min(1)
  .refine((path) => new TextEncoder().encode(path).length <= MAX_STORAGE_PATH_BYTES);
const sourceFields = z.strictObject({
  path: indexedPath,
  enabled: z.boolean(),
  exclusions: z.array(indexedPath),
});
const version = { id: z.int().positive(), revision: z.int().positive() };
export const sourceVersionsSchema = z.array(z.strictObject(version)).max(100);
const contentSourceSchema = sourceFields.extend({
  ...version,
  managed: z.boolean().optional(),
  displayPath: z.string().min(1).optional(),
  lastScannedAt: z.iso.datetime().nullable(),
});
export type ContentSourceDto = z.infer<typeof contentSourceSchema>;
export const contentSourcesSchema = z.strictObject({
  sources: z.array(contentSourceSchema).max(100),
});
export const contentSourcesUpdateSchema = z.strictObject({
  sources: z.array(z.union([sourceFields, sourceFields.extend(version)])).max(100),
  sourceVersions: sourceVersionsSchema,
});
export type ContentSourcesUpdate = z.infer<typeof contentSourcesUpdateSchema>;
export const contentSourcesSaveResultSchema = contentSourcesSchema.extend({
  cleanupPending: z.number().int().nonnegative(),
});
