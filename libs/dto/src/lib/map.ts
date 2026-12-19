import { z } from 'zod';

const packageId = z.string().regex(/^[a-z0-9-]{1,64}$/);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const bytes = z.number().int().positive();
export const mapFileSchema = z.strictObject({
  id: packageId,
  name: z.string().trim().min(1).max(100),
  version: z.string().trim().min(1).max(64),
  kind: z.enum(['tiles', 'boundaries']),
  bytes,
  attribution: z.string().trim().min(1).max(500),
});
export const mapImportSchema = mapFileSchema.extend({ bytes: z.coerce.number().int().positive() });
const entry = mapFileSchema.extend({ sha256 });
export const mapPackagesSchema = z.strictObject({
  catalogSource: z.enum(['builtin', 'custom']),
  catalog: z.array(
    entry.extend({ url: z.url(), layers: z.array(z.object({ url: z.url(), bytes })).optional() }),
  ),
  installed: z.array(entry.extend({ active: z.boolean(), layerSizes: z.array(bytes).optional() })),
  freeBytes: z.number().int().nonnegative(),
  job: z
    .strictObject({
      id: packageId,
      received: z.number().int().nonnegative(),
      bytes,
      state: z.enum(['downloading', 'validating', 'failed']),
      error: z.string().optional(),
    })
    .optional(),
});
export const mapPackageActionSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('download'), id: packageId, sha256, url: z.url(), bytes }),
  z.strictObject({ action: z.literal('cancel') }),
  z.strictObject({ action: z.literal('remove'), id: packageId }),
  z.strictObject({ action: z.literal('select'), id: packageId.nullable() }),
]);
export const localMapSourceSchema = z
  .strictObject({
    id: packageId,
    sha256,
    name: z.string(),
    attribution: z.string(),
    minzoom: z.number().int(),
    maxzoom: z.number().int(),
    bounds: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    vectorLayers: z.array(z.string()).optional(),
  })
  .nullable();
export type LocalMapSource = z.infer<typeof localMapSourceSchema>;
export type MapPackages = z.infer<typeof mapPackagesSchema>;
export type MapFile = z.infer<typeof mapFileSchema>;
export type MapPackageAction = z.infer<typeof mapPackageActionSchema>;
