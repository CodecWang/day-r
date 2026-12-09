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
    const result = await createImageProcessor(join(directory, 'media'), logger)(source, false);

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
    const result = await createImageProcessor(join(directory, 'media'), logger)(source, false);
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

  it('counts invalid images, completes partial imports, and removes only stale path records', async () => {
    const source = await image();
    await writeFile(join(directory, 'broken.jpg'), 'not an image');
    const repo = repository();
    const missing = join(directory, 'missing.png');
    vi.mocked(repo.filesWithin).mockResolvedValue([{ filePath: source }, { filePath: missing }]);
    const progress = vi.fn<JobContext['progress']>().mockResolvedValue(undefined);
    const process = createProcessor(repo, join(directory, 'media'), logger);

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
      const process = createProcessor(repo, join(directory, 'media'), logger);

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
    const process = createProcessor(repo, join(directory, 'media'), logger);
    await expect(
      process(
        {
          type: 'upload',
          taskId: 'task0001',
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
});
