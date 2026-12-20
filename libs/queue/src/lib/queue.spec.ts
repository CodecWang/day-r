import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  ingestionJobSchema,
  getAppDataPaths,
  isPrivatePath,
  libraryStorage,
  PRIVATE_MARKER,
  PRIVATE_MARKER_CONTENT,
  resolveDataDirectory,
  resolveStorageDirectory,
  resolveUploadDirectory,
  resolveWithin,
  storageDisplayPath,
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

    it('authorizes only the assigned private tree and verifies its marker and ancestors', async () => {
      temporary = await realpath(await mkdtemp(join(process.cwd(), '.day-r-storage-')));
      const config = { appDataRoot: join(temporary, 'data'), storageDirs: [temporary] };
      const parent = join(temporary, '.dayr-private');
      const root = join(parent, 'family-1234abcd');
      const child = join(root, 'child');
      const other = join(parent, 'else-1234abcd');
      const scoped = libraryStorage(config, root);
      await mkdir(child, { recursive: true });
      await mkdir(other);
      const marker = join(parent, PRIVATE_MARKER);
      await expect(resolveStorageDirectory(scoped, root)).rejects.toMatchObject({
        kind: 'invalid',
      });
      await writeFile(marker, 'foreign marker');
      await expect(resolveStorageDirectory(scoped, root)).rejects.toMatchObject({
        kind: 'invalid',
      });
      await writeFile(marker, PRIVATE_MARKER_CONTENT);
      expect(await resolveUploadDirectory(scoped, child, [root])).toBe(child);
      await expect(resolveUploadDirectory(scoped, child, [temporary])).rejects.toMatchObject({
        kind: 'invalid',
      });
      await expect(resolveStorageDirectory(config, root)).rejects.toMatchObject({
        kind: 'invalid',
      });
      expect(isPrivatePath('C:\\photos\\.DAYR-PRIVATE\\hidden')).toBe(true);
      expect(isPrivatePath('.dayr-private-copy')).toBe(false);
      for (const path of [
        parent,
        other,
        `${other}/../family-1234abcd`,
        join(root, '.DAYR-PRIVATE'),
        join(root, '.dayr-trash'),
      ]) {
        await expect(resolveStorageDirectory(scoped, path)).rejects.toMatchObject({
          kind: 'invalid',
        });
      }
      const alias = join(temporary, 'alias');
      await symlink(root, alias);
      await expect(
        resolveStorageDirectory({ ...config, storageDirs: [alias] }, alias),
      ).rejects.toMatchObject({ kind: 'invalid' });
      await rm(marker);
      await writeFile(join(temporary, 'fake'), PRIVATE_MARKER_CONTENT);
      await symlink(join(temporary, 'fake'), marker);
      await expect(resolveStorageDirectory(scoped, root)).rejects.toMatchObject({
        kind: 'invalid',
      });
    });

    it('maps only complete mount boundaries and never authorizes a display root', async () => {
      const config = storageEnvSchema.parse({
        APP_DATA_ROOT: '/data',
        STORAGE_DIRS: JSON.stringify([
          { path: '/photos', displayPathEnv: 'DAYR_DISPLAY_PHOTOS' },
          { path: '/archive', displayPath: '/volume2/family/' },
          { path: '/local' },
        ]),
        DAYR_DISPLAY_PHOTOS: '/volume1/Family "A"',
      });
      expect(storageDisplayPath(config, '/photos')).toBe('/volume1/Family "A"');
      expect(storageDisplayPath(config, '/photos/旅行/a.jpg')).toBe(
        '/volume1/Family "A"/旅行/a.jpg',
      );
      expect(storageDisplayPath(config, '/archive/a.jpg')).toBe('/volume2/family/a.jpg');
      expect(storageDisplayPath(config, '/photos-old/a.jpg')).toBe('/photos-old/a.jpg');
      expect(storageDisplayPath(config, '/local/a.jpg')).toBe('/local/a.jpg');
      await expect(resolveStorageDirectory(config, '/volume2/family')).rejects.toMatchObject({
        kind: 'invalid',
      });
    });

    it('displays Windows drive and UNC host paths independently of the runtime platform', () => {
      const path = join(tmpdir(), 'dayr-photos');
      const archive = join(tmpdir(), 'dayr-archive');
      const config = storageEnvSchema.parse({
        APP_DATA_ROOT: join(tmpdir(), 'dayr-data'),
        STORAGE_DIRS: JSON.stringify([
          { path, displayPathEnv: 'DAYR_DISPLAY_PHOTOS' },
          { path: archive, displayPath: '//nas/share/Family' },
        ]),
        DAYR_DISPLAY_PHOTOS: 'D:/My Photos/旅行',
      });
      expect(storageDisplayPath(config, join(path, '2026', 'a.jpg'))).toBe(
        'D:\\My Photos\\旅行\\2026\\a.jpg',
      );
      expect(storageDisplayPath(config, join(archive, '2025', 'b.jpg'))).toBe(
        '\\\\nas\\share\\Family\\2025\\b.jpg',
      );
      expect(() =>
        storageEnvSchema.parse({
          APP_DATA_ROOT: join(tmpdir(), 'dayr-data'),
          STORAGE_DIRS: JSON.stringify([
            { path, displayPath: 'D:/Photos' },
            { path: archive, displayPath: 'd:\\photos\\2026' },
          ]),
        }),
      ).toThrow('Displayed storage roots must not overlap');
    });

    it('rejects invalid paths and overlapping deployment roots', () => {
      expect(() =>
        storageEnvSchema.parse({ APP_DATA_ROOT: '/data', STORAGE_DIRS: 'bad json' }),
      ).toThrow(SyntaxError);

      const readConfig = (
        roots: { path: string; displayPath?: string; displayPathEnv?: string }[],
      ) => storageEnvSchema.parse({ APP_DATA_ROOT: '/data', STORAGE_DIRS: JSON.stringify(roots) });
      expect(() => readConfig([])).toThrow('STORAGE_DIRS');
      expect(() => readConfig([{ path: 'relative' }])).toThrow('absolute path');
      expect(() => readConfig([{ path: '/photos', displayPath: 'relative' }])).toThrow(
        'absolute path',
      );
      expect(() => readConfig([{ path: '/photos', displayPathEnv: 'DATABASE_URL' }])).toThrow(
        'displayPathEnv',
      );
      expect(() =>
        readConfig([{ path: '/photos', displayPathEnv: 'DAYR_DISPLAY_MISSING' }]),
      ).toThrow('DAYR_DISPLAY_MISSING');
      expect(() =>
        readConfig([
          { path: '/photos', displayPath: '/volume1' },
          { path: '/archive', displayPath: '/volume1/old' },
        ]),
      ).toThrow('Displayed storage roots must not overlap');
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
