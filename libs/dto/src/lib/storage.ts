import { z } from 'zod';

export const storageRootsDtoSchema = z.strictObject({
  roots: z.array(z.strictObject({ path: z.string().min(1) })),
});
export const storageBrowseQuerySchema = z.strictObject({ path: z.string().min(1) });
export const storageBrowseDtoSchema = z.strictObject({
  path: z.string(),
  parent: z.string().nullable(),
  directories: z.array(z.strictObject({ name: z.string(), path: z.string() })),
});

export type StorageRootsDto = z.infer<typeof storageRootsDtoSchema>;
export type StorageBrowseQuery = z.infer<typeof storageBrowseQuerySchema>;
export type StorageBrowseDto = z.infer<typeof storageBrowseDtoSchema>;

// DTO paths are normalized absolute paths; filesystem authorization stays on the server.
export function storagePathContains(parent: string, path: string) {
  const windows = /^(?:[a-z]:[\\/]|\\\\)/i.test(parent);
  const normalize = (value: string) =>
    (windows ? value.replaceAll('\\', '/').toLowerCase() : value).replace(/\/+$/, '');
  const root = normalize(parent);
  const child = normalize(path);
  return child === root || child.startsWith(`${root}/`);
}
