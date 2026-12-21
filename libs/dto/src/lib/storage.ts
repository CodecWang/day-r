import { z } from 'zod';

const bytes = z.int().nonnegative();
export const resourceStorageSchema = z.strictObject({
  models: z.strictObject({ detector: bytes, standard: bytes, light: bytes, semantic: bytes }),
  maps: z.strictObject({ tiles: bytes, boundaries: bytes, freeBytes: bytes }),
});

export const storageRootsDtoSchema = z.strictObject({
  roots: z.array(
    z.strictObject({ path: z.string().min(1), displayPath: z.string().min(1).optional() }),
  ),
});
export const storageBrowseQuerySchema = z.strictObject({ path: z.string().min(1) });
export const directoryNameSchema = z
  .string()
  .trim()
  .min(1)
  .refine((name) => !/[\\/:*?"<>|\p{Cc}]/u.test(name) && !name.endsWith('.'))
  .refine((name) => new TextEncoder().encode(name).length <= 255);
export const createDirectorySchema = storageBrowseQuerySchema.extend({ name: directoryNameSchema });
export const storageBrowseDtoSchema = z.strictObject({
  sourceInUse: z.boolean().optional(),
  sourceConflict: z.enum(['exact', 'inside', 'contains']).optional(),
  path: z.string(),
  displayPath: z.string().min(1).optional(),
  parent: z.string().nullable(),
  writable: z.boolean(),
  directories: z.array(z.strictObject({ name: z.string(), path: z.string() })),
});

export type StorageRootsDto = z.infer<typeof storageRootsDtoSchema>;
export type StorageBrowseQuery = z.infer<typeof storageBrowseQuerySchema>;
export type StorageBrowseDto = z.infer<typeof storageBrowseDtoSchema>;

export function storageLabels(paths: readonly string[]) {
  const folders = paths.map((path) => {
    const windows = !path.startsWith('/');
    const parts = path.split(windows ? /[\\/]/ : '/').filter(Boolean);
    if (!parts.length) return ['/'];
    if (windows && parts.length === 1 && /^[a-z]:$/i.test(parts[0])) return [path];
    return parts;
  });
  const counts = new Map<string, number>();
  for (const parts of folders) {
    const name = parts.at(-1)!;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return folders.map((parts) => {
    const name = parts.at(-1)!;
    if (counts.get(name) === 1) return name;
    let depth = 1;
    for (const other of folders) {
      if (other === parts) continue;
      let shared = 0;
      while (shared < parts.length && parts.at(-shared - 1) === other.at(-shared - 1)) shared++;
      depth = Math.max(depth, shared + 1);
    }
    return parts.slice(-depth).join(' › ');
  });
}

// DTO paths are normalized absolute paths; filesystem authorization stays on the server.
export function storagePathContains(parent: string, path: string) {
  const windows = /^(?:[a-z]:[\\/]|\\\\)/i.test(parent);
  const normalize = (value: string) =>
    (windows ? value.replaceAll('\\', '/').toLowerCase() : value).replace(/\/+$/, '');
  const root = normalize(parent);
  const child = normalize(path);
  return child === root || child.startsWith(`${root}/`);
}
