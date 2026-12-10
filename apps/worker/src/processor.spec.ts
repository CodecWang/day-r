import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { collectImages } from './files.ts';
import { createImageProcessor, type WorkerLogger } from './image.ts';
import type { JobContext } from '@day-r/queue';
import { createProcessor } from './processor.ts';
import type { WorkerRepository } from './repository.ts';

describe('image ingestion', () => {
  let directory: string;
  const logger = { error: vi.fn<WorkerLogger['error']>(), warn: vi.fn<WorkerLogger['warn']>() };

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), 'day-r-worker-unit-')));
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
    vi.clearAllMocks();
  });

  async function image(name = 'image.png') {
    const file = join(directory, name);
    await sharp({ create: { width: 80, height: 40, channels: 3, background: '#ff0000' } })
      .png()
      .toFile(file);
    return file;
  }

  function repository(): WorkerRepository {
    return {
      findPhotoDirs: vi
        .fn<WorkerRepository['findPhotoDirs']>()
        .mockResolvedValue(JSON.stringify([directory])),
      findTask: vi.fn<WorkerRepository['findTask']>().mockResolvedValue({
        status: 'pending',
        total: 0,
        processed: 0,
        success: 0,
        failed: 0,
        skipped: 0,
      }),
      updateTask: vi.fn<WorkerRepository['updateTask']>().mockResolvedValue(),
      saveImage: vi
        .fn<WorkerRepository['saveImage']>()
        .mockResolvedValue({ photoId: 'photo001', created: true }),
      filesWithin: vi.fn<WorkerRepository['filesWithin']>().mockResolvedValue([]),
      removeFile: vi.fn<WorkerRepository['removeFile']>().mockResolvedValue(),
    };
  }

  it('orients images, emits three WebP thumbnails and preserves scanned originals', async () => {
    const source = join(directory, 'rotated.jpg');
    await sharp({ create: { width: 80, height: 40, channels: 3, background: '#00ff00' } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .withExif({ IFD0: { Make: 'Test Camera', Model: 'Test Model' } })
      .toFile(source);
    const original = await readFile(source);
    const result = await createImageProcessor(join(directory, 'media'), logger)(source);

    expect(result.ratio).toBe(0.5);
    expect(result.exif).toMatchObject({ cameraMake: 'Test Camera', cameraModel: 'Test Model' });
    expect(result.blurHash).toHaveLength(28);
    expect(result.thumbnails.map(({ type }) => type)).toEqual(['sm', 'md', 'lg']);
    for (const thumbnail of result.thumbnails) {
      const metadata = await sharp(
        join(directory, 'media', 'thumbnails', thumbnail.filePath),
      ).metadata();
      expect(metadata.format).toBe('webp');
      expect(metadata.width).toBe(40);
      expect(metadata.height).toBe(80);
    }
    expect(await readFile(source)).toEqual(original);
    expect(logger.warn).not.toHaveBeenCalled();
    const scan = await collectImages([directory], [join(directory, 'media', 'thumbnails')]);
    expect(scan.files).toEqual([source]);
  });

  it('generates the exact three thumbnail bounding boxes for large input', async () => {
    const source = join(directory, 'large.png');
    await sharp({ create: { width: 3000, height: 1500, channels: 3, background: '#ffffff' } })
      .png()
      .toFile(source);
    const result = await createImageProcessor(join(directory, 'media'), logger)(source);
    expect(result.thumbnails.map(({ type, width, height }) => ({ type, width, height }))).toEqual([
      { type: 'sm', width: 256, height: 128 },
      { type: 'md', width: 1024, height: 512 },
      { type: 'lg', width: 2048, height: 1024 },
    ]);
  });

  it('deduplicates overlapping scan roots and does not follow directory symlinks', async () => {
    const child = join(directory, 'child');
    await mkdir(child);
    await image('child/image.png');
    await symlink(directory, join(child, 'loop'));

    const scan = await collectImages([child, directory, directory]);

    expect(scan.roots).toEqual([directory]);
    expect(scan.files).toEqual([join(child, 'image.png')]);
  });

  it('maps queued host sources and rejects jobs outside the worker storage allowlist', async () => {
    const source = await image();
    await mkdir(join(directory, 'media', 'uploads'), { recursive: true });
    await image('media/uploads/managed.png');
    const repo = repository();
    const process = createProcessor(
      repo,
      {
        data: { path: '/nas/.day-r', mountPath: join(directory, 'media') },
        roots: [{ path: '/nas/photos', mountPath: directory }],
      },
      logger,
    );
    const context = {
      attempt: 1,
      maxAttempts: 1,
      progress: vi.fn<JobContext['progress']>().mockResolvedValue(),
    };
    const result = await process(
      { type: 'scan', taskId: 'task0001', photoDirs: ['/nas/photos'] },
      context,
    );
    expect(result.success).toBe(1);
    expect(result.total).toBe(1);
    expect(repo.saveImage).toHaveBeenCalledWith(expect.objectContaining({ filePath: source }), []);
    vi.mocked(repo.saveImage).mockClear();
    await expect(
      process({ type: 'scan', taskId: 'task0002', photoDirs: [directory] }, context),
    ).rejects.toMatchObject({ kind: 'invalid' });
    expect(repo.saveImage).not.toHaveBeenCalled();
  });

  it('counts invalid images, completes partial imports, and removes only stale path records', async () => {
    const source = await image();
    await writeFile(join(directory, 'broken.jpg'), 'not an image');
    const repo = repository();
    const missing = join(directory, 'missing.png');
    vi.mocked(repo.filesWithin).mockResolvedValue([{ filePath: source }, { filePath: missing }]);
    const progress = vi.fn<JobContext['progress']>().mockResolvedValue(undefined);
    const process = createProcessor(
      repo,
      {
        data: { path: join(directory, 'media') },
        roots: [{ path: directory }],
      },
      logger,
    );

    const result = await process(
      { type: 'scan', taskId: 'task0001', photoDirs: [directory] },
      {
        attempt: 1,
        maxAttempts: 3,
        progress,
      },
    );

    expect(result).toEqual({ total: 2, processed: 2, success: 1, failed: 1, skipped: 0 });
    expect(repo.updateTask).toHaveBeenLastCalledWith('task0001', { ...result, status: 'partial' });
    expect(repo.removeFile).toHaveBeenCalledExactlyOnceWith(missing);
    expect(logger.error).toHaveBeenCalledOnce();
    expect(await readFile(source)).not.toHaveLength(0);
  });

  it.each([
    [1, 'pending'],
    [3, 'failed'],
  ] as const)(
    'propagates persistence failures on attempt %i and records %s',
    async (attempt, status) => {
      await image();
      const repo = repository();
      const error = new Error('Database offline');
      vi.mocked(repo.saveImage).mockRejectedValue(error);
      const process = createProcessor(
        repo,
        {
          data: { path: join(directory, 'media') },
          roots: [{ path: directory }],
        },
        logger,
      );

      await expect(
        process(
          { type: 'scan', taskId: 'task0001', photoDirs: [directory] },
          {
            attempt,
            maxAttempts: 3,
            progress: vi.fn<JobContext['progress']>().mockResolvedValue(undefined),
          },
        ),
      ).rejects.toBe(error);

      expect(repo.updateTask).toHaveBeenLastCalledWith('task0001', { status });
      expect(repo.removeFile).not.toHaveBeenCalled();
    },
  );

  it('does not reprocess a durably completed upload after its staged files were removed', async () => {
    const repo = repository();
    vi.mocked(repo.findTask).mockResolvedValue({
      status: 'completed',
      total: 1,
      processed: 1,
      success: 1,
      failed: 0,
      skipped: 0,
    });
    const process = createProcessor(
      repo,
      {
        data: { path: join(directory, 'media') },
        roots: [{ path: directory }],
      },
      logger,
    );
    await expect(
      process(
        {
          type: 'upload',
          taskId: 'task0001',
          targetDir: directory,
          files: [{ name: 'image.png', path: 'file0001' }],
          albumIds: [],
        },
        { attempt: 2, maxAttempts: 3, progress: vi.fn<JobContext['progress']>() },
      ),
    ).resolves.toMatchObject({ success: 1 });
    expect(repo.saveImage).not.toHaveBeenCalled();
    expect(repo.updateTask).not.toHaveBeenCalled();
    expect(await readdir(directory)).toEqual([]);
  });

  it('persists uploaded originals in the selected mapped directory and only cleans staging', async () => {
    const media = join(directory, 'media');
    const target = join(directory, 'photos', 'school');
    const staging = join(media, 'uploads', 'task0001');
    await mkdir(staging, { recursive: true });
    await mkdir(target, { recursive: true });
    const source = await image('media/uploads/task0001/file0001');
    const bytes = await readFile(source);
    const repo = repository();
    vi.mocked(repo.findPhotoDirs).mockResolvedValue(JSON.stringify(['/nas/photos/school']));
    const process = createProcessor(
      repo,
      {
        data: { path: '/nas/.day-r', mountPath: media },
        roots: [{ path: '/nas/photos', mountPath: join(directory, 'photos') }],
      },
      logger,
    );
    const result = await process(
      {
        type: 'upload',
        taskId: 'task0001',
        targetDir: '/nas/photos/school',
        files: [{ name: '../../escape.png', path: 'file0001' }],
        albumIds: ['album001'],
      },
      { attempt: 1, maxAttempts: 3, progress: vi.fn<JobContext['progress']>().mockResolvedValue() },
    );
    expect(result).toMatchObject({ success: 1, failed: 0 });
    const [persisted] = await readdir(target);
    expect(persisted).toMatch(/^[a-f0-9]{32}\.png$/);
    expect(await readFile(join(target, persisted))).toEqual(bytes);
    expect(repo.saveImage).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: join(target, persisted),
      }),
      ['album001'],
    );
    expect(await readdir(join(media, 'uploads'))).toEqual([]);
    expect((await readdir(media)).sort()).toEqual(['thumbnails', 'uploads']);
  });

  it('rechecks current content sources before processing a queued upload', async () => {
    const staging = join(directory, 'media', 'uploads', 'task0001');
    await mkdir(staging, { recursive: true });
    await image('media/uploads/task0001/file0001');
    const repo = repository();
    vi.mocked(repo.findPhotoDirs).mockResolvedValue('[]');
    const process = createProcessor(
      repo,
      {
        data: { path: join(directory, 'media') },
        roots: [{ path: directory }],
      },
      logger,
    );
    await expect(
      process(
        {
          type: 'upload',
          taskId: 'task0001',
          targetDir: directory,
          files: [{ name: 'image.png', path: 'file0001' }],
          albumIds: [],
        },
        { attempt: 1, maxAttempts: 1, progress: vi.fn<JobContext['progress']>() },
      ),
    ).rejects.toMatchObject({ kind: 'invalid' });
    expect(repo.saveImage).not.toHaveBeenCalled();
    expect(await readdir(staging)).toEqual(['file0001']);
  });

  it('reuses matching upload files on retry but never overwrites different content or symlinks', async () => {
    const source = await image();
    const target = join(directory, 'photos');
    await mkdir(target);
    const prepare = createImageProcessor(join(directory, 'media'), logger);
    const first = await prepare(source, target);
    expect((await prepare(source, target)).filePath).toBe(first.filePath);
    await writeFile(first.filePath, 'existing user data');
    await expect(prepare(source, target)).rejects.toThrow('different content');
    expect(await readFile(first.filePath, 'utf8')).toBe('existing user data');
    await rm(first.filePath);
    await symlink(source, first.filePath);
    await expect(prepare(source, target)).rejects.toThrow('different content');
  });
});
