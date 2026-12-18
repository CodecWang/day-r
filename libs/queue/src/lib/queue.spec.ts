import { mkdtemp, mkdir, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  ingestionJobSchema,
  getAppDataPaths,
  resolveDataDirectory,
  resolveStorageDirectory,
  resolveUploadDirectory,
  resolveWithin,
  storageEnvSchema,
} from '../index.js';

describe('job and storage contracts', () => {
  it('requires an explicit positive database library ID', () => {
    const scan = {
      type: 'scan',
      sourceVersions: [{ id: 1, revision: 1 }],
      taskId: 'task0001',
      photoDirs: ['/photos'],
    };
    expect(ingestionJobSchema.safeParse(scan).success).toBe(false);
    for (const libraryId of [0, -1, 1.5, '2', 2 ** 31])
      expect(ingestionJobSchema.safeParse({ ...scan, libraryId }).success).toBe(false);
    expect(ingestionJobSchema.parse({ ...scan, libraryId: 2 }).libraryId).toBe(2);
  });

  it('rejects upload path traversal and relative scan roots', () => {
    expect(
      ingestionJobSchema.safeParse({
        type: 'upload',
        libraryId: 1,
        sourceVersions: [{ id: 1, revision: 1 }],
        taskId: 'task0001',
        targetDir: '/photos',
        files: [{ name: 'image.png', path: '../image' }],
        albumIds: [],
      }).success,
    ).toBe(false);
    expect(
      ingestionJobSchema.safeParse({
        type: 'scan',
        libraryId: 1,
        sourceVersions: [{ id: 1, revision: 1 }],
        taskId: 'task0001',
        photoDirs: ['./photos'],
      }).success,
    ).toBe(false);
  });

  it('requires an absolute explicit upload target in queued jobs', () => {
    const upload = {
      type: 'upload',
      libraryId: 1,
      sourceVersions: [{ id: 1, revision: 1 }],
      taskId: 'task0001',
      files: [{ name: 'image.png', path: 'file0001' }],
      albumIds: [],
    };
    expect(ingestionJobSchema.safeParse(upload).success).toBe(false);
    expect(ingestionJobSchema.safeParse({ ...upload, targetDir: 'relative' }).success).toBe(false);
    expect(ingestionJobSchema.safeParse({ ...upload, targetDir: '/photos' }).success).toBe(true);
  });

  describe('deployment storage roots', () => {
    let temporary: string | undefined;
    afterEach(async () => {
      if (temporary) await rm(temporary, { recursive: true, force: true });
    });

    it('uses configured storage paths directly', async () => {
      temporary = await realpath(await mkdtemp(join(tmpdir(), 'day-r-storage-')));
      const photos = join(temporary, 'photos');
      await mkdir(join(photos, 'school'), { recursive: true });
      const family = join(temporary, 'family');
      await mkdir(family);
      const data = join(temporary, '.day-r');
      const manual = storageEnvSchema.parse({
        APP_DATA_ROOT: data,
        STORAGE_DIRS: JSON.stringify([{ path: photos }]),
      });
      expect(await resolveStorageDirectory(manual, join(photos, 'school'))).toBe(
        join(photos, 'school'),
      );
      const configured = storageEnvSchema.parse({
        APP_DATA_ROOT: data,
        STORAGE_DIRS: JSON.stringify([{ path: photos }, { path: family }]),
      });
      expect(await resolveStorageDirectory(configured, join(photos, 'school'))).toBe(
        join(photos, 'school'),
      );
      expect(await resolveStorageDirectory(configured, family)).toBe(family);
      await expect(resolveStorageDirectory(configured, `${photos}-other`)).rejects.toMatchObject({
        kind: 'invalid',
      });
      await expect(
        resolveStorageDirectory(configured, join(photos, '../../etc')),
      ).rejects.toMatchObject({ kind: 'invalid' });
      await symlink(temporary, join(photos, 'escape'));
      await expect(
        resolveStorageDirectory(configured, join(photos, 'escape')),
      ).rejects.toMatchObject({ kind: 'invalid' });
      await expect(
        resolveStorageDirectory(configured, join(photos, 'missing')),
      ).rejects.toMatchObject({ kind: 'missing' });
    });

    it('uses the application data path directly and excludes it from storage access', async () => {
      temporary = await realpath(await mkdtemp(join(tmpdir(), 'day-r-storage-')));
      const data = join(temporary, '.day-r');
      const config = storageEnvSchema.parse({
        APP_DATA_ROOT: data,
        STORAGE_DIRS: JSON.stringify([{ path: temporary }]),
      });

      expect(await resolveDataDirectory(config)).toBe(data);
      await mkdir(data);
      expect(await resolveDataDirectory(config)).toBe(data);
      await expect(resolveStorageDirectory(config, data)).rejects.toMatchObject({
        kind: 'invalid',
      });
    });

    it('reserves the trash subtree at any depth without hiding similarly named folders', async () => {
      temporary = await realpath(await mkdtemp(join(tmpdir(), 'day-r-trash-')));
      const config = { appDataRoot: join(temporary, 'data'), storageDirs: [temporary] };
      const hidden = join(temporary, 'family', '.dayr-trash', '2026');
      const ordinary = join(temporary, 'family', '.dayr-trash-backup');
      await mkdir(hidden, { recursive: true });
      await mkdir(ordinary);
      await expect(resolveStorageDirectory(config, hidden)).rejects.toMatchObject({
        kind: 'invalid',
      });
      await expect(resolveUploadDirectory(config, hidden, [temporary])).rejects.toMatchObject({
        kind: 'invalid',
      });
      expect(await resolveStorageDirectory(config, ordinary)).toBe(ordinary);
    });

    it('rejects invalid paths and overlapping deployment roots', () => {
      expect(() =>
        storageEnvSchema.parse({ APP_DATA_ROOT: '/data', STORAGE_DIRS: 'bad json' }),
      ).toThrow(SyntaxError);

      const readConfig = (roots: { path: string }[]) =>
        storageEnvSchema.parse({ APP_DATA_ROOT: '/data', STORAGE_DIRS: JSON.stringify(roots) });
      expect(() => readConfig([])).toThrow('STORAGE_DIRS');
      expect(() => readConfig([{ path: 'relative' }])).toThrow('absolute path');
      expect(() => readConfig([{ path: '/data/photos' }])).toThrow('inside');
      expect(() => readConfig([{ path: '/photos' }, { path: '/photos/school' }])).toThrow(
        'overlap',
      );
    });

    it('combines application fields and normalized storage in one environment parse', () => {
      const schema = z
        .object({ API_PORT: z.coerce.number().int() })
        .and(storageEnvSchema.transform((storage) => ({ storage })));
      const env = {
        API_PORT: '1225',
        APP_DATA_ROOT: '/data/cache/..',
        STORAGE_DIRS: JSON.stringify([{ path: '/photos/album/..' }]),
      };
      expect(schema.parse(env)).toEqual({
        API_PORT: 1225,
        storage: { appDataRoot: '/data', storageDirs: ['/photos'] },
      });
      expect(() => schema.parse({ ...env, API_PORT: 'invalid' })).toThrow('API_PORT');
      expect(() => schema.parse({ ...env, STORAGE_DIRS: '[{"path":"/data/photos"}]' })).toThrow(
        'inside',
      );
    });
  });

  it('confines storage paths and requires a shared absolute media root', () => {
    expect(() => getAppDataPaths('./media')).toThrow('absolute path');
    expect(() => resolveWithin('/media/uploads', '../outside')).toThrow('inside');
    expect(() => resolveWithin('/media/uploads', '/elsewhere/file')).toThrow('inside');
    expect(resolveWithin('/media/uploads', 'task0001/file0001')).toBe(
      '/media/uploads/task0001/file0001',
    );
  });
});
