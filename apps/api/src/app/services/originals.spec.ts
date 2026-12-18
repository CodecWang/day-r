import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { afterEach, expect, it } from 'vitest';

import { NotFoundError } from '../http-errors.ts';
import { openOriginal } from './originals.ts';

const root = resolve(`.originals-${randomUUID()}`);
const storage = { storageDirs: [root], appDataRoot: join(root, 'reserved') };
const bytes = Buffer.from([0xff, 0xd8, 0, 0xff, 0xd9]);
const hash = createHash('md5').update(bytes).digest('hex');

afterEach(() => rm(root, { recursive: true, force: true }));

async function copy(relativePath: string, data = bytes) {
  const filePath = join(root, relativePath);
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, data);
  const { size, mtimeNs } = await stat(filePath, { bigint: true });
  return {
    filePath,
    relativePath,
    indexedSize: size,
    indexedMtimeNs: mtimeNs,
    Source: { path: root },
  };
}

function daos(...files: Awaited<ReturnType<typeof copy>>[]) {
  return { photo: { findOriginals: async () => ({ hash, PhotoFile: files }) } };
}

it('falls back from missing, changed and same-size wrong bytes to the first matching copy', async () => {
  const missing = await copy('missing.jpg');
  await rm(missing.filePath);
  const stale = await copy('stale.jpg');
  stale.indexedMtimeNs--;
  const wrong = await copy('wrong.jpg', Buffer.alloc(bytes.length));
  const good = await copy('nested/旅行.JpG');
  const last = await copy('last.jpg');
  const result = await openOriginal(daos(missing, stale, wrong, good, last), 'photo001', storage);
  try {
    expect(result).toMatchObject({ filename: '旅行.JpG', size: bytes.length, hash });
    expect(await result?.handle.readFile()).toEqual(bytes);
  } finally {
    await result?.handle.close();
  }
});

it('rejects symlinks, mismatched paths, reserved data and unconfigured storage', async () => {
  const good = await copy('nested/ok.jpg');
  const reserved = await copy('reserved/no.jpg');
  await symlink(good.filePath, join(root, 'alias.jpg'));
  await symlink(dirname(good.filePath), join(root, 'alias'));
  const alias = (relativePath: string) => ({
    ...good,
    relativePath,
    filePath: join(root, relativePath),
  });
  const files = daos(
    alias('alias.jpg'),
    alias('alias/ok.jpg'),
    { ...good, relativePath: 'other.jpg' },
    reserved,
  );
  expect(await openOriginal(files, 'photo001', storage)).toBeNull();
  expect(await openOriginal(daos(good), 'photo001', { ...storage, storageDirs: [] })).toBeNull();
});

it('distinguishes an invisible photo from a visible photo without available copies', async () => {
  const hidden = { photo: { findOriginals: async () => null } };
  await expect(openOriginal(hidden, 'photo001', storage)).rejects.toThrow(NotFoundError);
  expect(await openOriginal(daos(), 'photo001', storage)).toBeNull();
});
