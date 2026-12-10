import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createStorageConfig,
  ingestionJobSchema,
  mediaPaths,
  resolveStorageDirectory,
  resolveWithin,
  storageConfigFromEnv,
} from '../index.js';

describe('job and storage contracts', () => {
  it('rejects upload path traversal and relative scan roots', () => {
    expect(
      ingestionJobSchema.safeParse({
        type: 'upload',
        taskId: 'task0001',
        targetDir: '/photos',
        files: [{ name: 'image.png', path: '../image' }],
        albumIds: [],
      }).success,
    ).toBe(false);
    expect(
      ingestionJobSchema.safeParse({
        type: 'scan',
        taskId: 'task0001',
        photoDirs: ['./photos'],
      }).success,
    ).toBe(false);
  });

  it('requires an absolute explicit upload target in queued jobs', () => {
    const upload = {
      type: 'upload',
      taskId: 'task0001',
      files: [{ name: 'image.png', path: 'file0001' }],
      albumIds: [],
    };
    expect(ingestionJobSchema.safeParse(upload).success).toBe(false);
    expect(ingestionJobSchema.safeParse({ ...upload, targetDir: 'relative' }).success).toBe(false);
    expect(ingestionJobSchema.safeParse({ ...upload, targetDir: '/photos' }).success).toBe(true);
  });

  describe('deployment storage mappings', () => {
    let temporary: string | undefined;
    afterEach(async () => {
      if (temporary) await rm(temporary, { recursive: true, force: true });
    });

    it('uses physical paths directly for manual deployments and translates container mounts', async () => {
      temporary = await realpath(await mkdtemp(join(tmpdir(), 'day-r-storage-')));
      const photos = join(temporary, 'photos');
      await mkdir(join(photos, 'school'), { recursive: true });
      const family = join(temporary, 'family');
      await mkdir(family);
      const data = join(temporary, '.day-r');
      const manual = storageConfigFromEnv({
        DAY_R_DATA_DIR: data,
        DAY_R_STORAGE_ROOTS: JSON.stringify([{ path: photos }]),
      });
      expect(await resolveStorageDirectory(manual, join(photos, 'school'))).toBe(
        join(photos, 'school'),
      );
      const docker = storageConfigFromEnv({
        DAY_R_DATA_DIR: '/volume1/.day-r',
        DAY_R_DATA_MOUNT_PATH: data,
        DAY_R_STORAGE_ROOTS: JSON.stringify([
          { path: '/volume1/photos', mountPath: photos },
          { path: '/volume1/family', mountPath: family },
        ]),
      });
      expect(await resolveStorageDirectory(docker, '/volume1/photos/school')).toBe(
        join(photos, 'school'),
      );
      expect(await resolveStorageDirectory(docker, '/volume1/family')).toBe(family);
      await expect(resolveStorageDirectory(docker, '/volume1/photos-other')).rejects.toMatchObject({
        kind: 'invalid',
      });
      await expect(
        resolveStorageDirectory(docker, '/volume1/photos/../../etc'),
      ).rejects.toMatchObject({ kind: 'invalid' });
      await symlink(temporary, join(photos, 'escape'));
      await expect(resolveStorageDirectory(docker, '/volume1/photos/escape')).rejects.toMatchObject(
        { kind: 'invalid' },
      );
      await expect(
        resolveStorageDirectory(docker, '/volume1/photos/missing'),
      ).rejects.toMatchObject({ kind: 'missing' });
    });

    it('rejects invalid and ambiguous deployment mappings', () => {
      const data = { path: '/data' };
      expect(() =>
        storageConfigFromEnv({ DAY_R_DATA_DIR: '/data', DAY_R_STORAGE_ROOTS: 'bad json' }),
      ).toThrow(SyntaxError);
      expect(() => createStorageConfig({ data, roots: [] })).toThrow('roots');
      expect(() => createStorageConfig({ data, roots: [{ path: 'relative' }] })).toThrow(
        'absolute path',
      );
      expect(() => createStorageConfig({ data, roots: [{ path: '/data/photos' }] })).toThrow(
        'inside',
      );
      expect(() =>
        createStorageConfig({ data, roots: [{ path: '/photos' }, { path: '/photos/school' }] }),
      ).toThrow('overlap');
      expect(() =>
        createStorageConfig({
          data,
          roots: [
            { path: '/photos', mountPath: '/storage' },
            { path: '/family', mountPath: '/storage/family' },
          ],
        }),
      ).toThrow('overlap');
    });
  });

  it('confines storage paths and requires a shared absolute media root', () => {
    expect(() => mediaPaths('./media')).toThrow('absolute path');
    expect(() => resolveWithin('/media/uploads', '../outside')).toThrow('inside');
    expect(() => resolveWithin('/media/uploads', '/elsewhere/file')).toThrow('inside');
    expect(resolveWithin('/media/uploads', 'task0001/file0001')).toBe(
      '/media/uploads/task0001/file0001',
    );
  });
});
