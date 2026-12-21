import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';
import { expect, it, vi } from 'vitest';

import { createPrismaClient, withLibrary } from '@day-r/db';

import { hashOriginal } from './image.ts';
import { prepareAsset } from './media-asset.ts';
import { createWorkerRepository } from './repository.ts';
import { fileStamp } from './scan.ts';

const url = process.env['MEDIA_TEST_DATABASE_URL'];

it.skipIf(!url)(
  'serializes equal imports across workers and rejects damaged shared previews',
  async () => {
    if (!url || !new URL(url).pathname.endsWith('/media_asset_test'))
      throw new Error('Use a disposable media_asset_test database');
    const db = createPrismaClient(url);
    const root = await mkdtemp(join(tmpdir(), 'dayr-media-'));
    vi.stubEnv('DATABASE_URL', url);
    try {
      const file = join(root, 'image.png');
      await sharp({ create: { width: 410, height: 250, channels: 3, background: 'orange' } })
        .png()
        .toFile(file);
      const identity = await hashOriginal(file);
      const imports = await Promise.all(
        [1, 2, 3].map(async (n) => {
          const source = join(root, `${n}`);
          await mkdir(source);
          const path = join(source, 'image.png');
          await writeFile(path, await readFile(file));
          const fingerprint = await fileStamp(path);
          const library = await db.library.create({
            data: { name: `Library ${n}`, Sources: { create: { path: source } } },
            include: { Sources: true },
          });
          const repo = createWorkerRepository(db);
          return () =>
            withLibrary(library.id, async () => {
              const published = vi.spyOn(repo.library, 'rememberPreviews');
              const image = await prepareAsset(
                repo,
                path,
                root,
                console,
                identity,
                'full',
                (image, publish) =>
                  repo.library.exclusive(async () => {
                    await publish();
                    await repo.saveImage(image, [], {
                      sourceId: library.Sources[0].id,
                      relativePath: 'image.png',
                      filePath: path,
                      fingerprint,
                    });
                    return image;
                  }),
              );
              return { image, writes: published.mock.calls.length };
            });
        }),
      );
      const [first, second] = await Promise.all([imports[0](), imports[1]()]);
      expect([first.writes, second.writes].sort()).toEqual([0, 2]);
      expect(first.image.photoId).not.toBe(second.image.photoId);
      expect(first.image.assetId).toBe(second.image.assetId);
      const preview = join(root, 'thumbnails', first.image.thumbnails[0].filePath);
      const bytes = await readFile(preview);
      await writeFile(preview, Buffer.alloc(bytes.length));
      expect((await imports[2]()).writes).toBe(2);
      expect(await readFile(preview)).toEqual(bytes);
      expect(await db.mediaAsset.count({ where: { id: identity.assetId } })).toBe(1);
    } finally {
      vi.unstubAllEnvs();
      await db.$disconnect();
      await rm(root, { recursive: true, force: true });
    }
  },
  20000,
);
