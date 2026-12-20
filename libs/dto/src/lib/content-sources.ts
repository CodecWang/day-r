import { z } from 'zod';

const sourceFields = z.strictObject({
  path: z.string().min(1).max(255),
  enabled: z.boolean(),
  exclusions: z.array(z.string().min(1).max(255)),
});
const version = { id: z.int().positive(), revision: z.int().positive() };
export const sourceVersionsSchema = z.array(z.strictObject(version)).max(100);
const contentSourceSchema = sourceFields.extend({
  ...version,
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
