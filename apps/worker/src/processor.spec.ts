import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';

import sharp from 'sharp';
import { afterEach, aroundEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  libraryId,
  type PrismaClient,
  SourceChangedError,
  withLibrary,
  type Library,
  type SourceRecord,
} from '@day-r/db';
import { PRIVATE_MARKER, PRIVATE_MARKER_CONTENT, type JobContext } from '@day-r/queue';

import { backfillGps } from './backfill-gps.ts';
import { captureTime } from './capture-time.ts';
import { collectImages } from './files.ts';
import {
  animationPlan,
  createImageProcessor,
  hashFile,
  hashOriginal,
  storeUpload,
  readImageMetadata,
  type WorkerLogger,
} from './image.ts';
import { openStill } from './media.ts';
import { createProcessor } from './processor.ts';
import { createWorkerRepository, type WorkerRepository } from './repository.ts';
import { fileStamp } from './scan.ts';
import { taskErrorCode } from './task-error.ts';

// A 96x64 solid red HEVC still, generated locally with macOS ImageIO.
const heic = Buffer.from(
  'AAAAJGZ0eXBoZWljAAAAAG1pZjFNaVBybWlhZk1pSEJoZWljAAABhW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAHBpY3QAAAAAAAAAAAAAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAAADnBpdG0AAAAAAAEAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAOVpcHJwAAAAxGlwY28AAAATY29scm5jbHgAAgACAAaAAAAADGNsbGkAywBAAAAAFGlzcGUAAAAAAAAAYAAAAEAAAAAJaXJvdAAAAAAQcGl4aQAAAAADCAgIAAAAcGh2Y0MBA3AAAACwAAAAAAAe8AD8/fj4AAALA6AAAQAXQAEMAf//A3AAAAMAsAAAAwAAAwAecCShAAEAIkIBAQNwAAADALAAAAMAAAMAHqAUIEHBD4h7kWVTcCAgYAiiAAEACUQBwGFyyERTZAAAABlpcG1hAAAAAAAAAAEAAQaBAgMFhoQAAAAeaWxvYwAAAABEAAABAAEAAAABAAABuQAAADAAAAABbWRhdAAAAAAAAABAAAAALCgBr6L6RoF8//3az//25fsv0ApPsW/MZRPkTI++Jff/6ZMj/T5txgg1N1n+',
  'base64',
);

describe('image ingestion', () => {
  aroundEach((run) => withLibrary(1, run));
  let directory: string;
  const sourceVersions = [{ id: 7, revision: 2 }];
  const jobScope = { libraryId: 1, sourceVersions };
  let root: SourceRecord;
  const logger = { error: vi.fn<WorkerLogger['error']>(), warn: vi.fn<WorkerLogger['warn']>() };

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(process.cwd(), '.day-r-worker-unit-')));
    root = {
      ...sourceVersions[0],
      path: directory,
      enabled: true,
      exclusions: [],
      lastScannedAt: null,
      lastScannedRevision: null,
    };
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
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

  function databaseRepository(tx: object) {
    return createWorkerRepository({
      ...tx,
      $transaction: async (work: (client: object) => Promise<unknown>) => work(tx),
    } as unknown as PrismaClient);
  }

  function repository(): WorkerRepository {
    const pending: { id: number; kind: string; filePath: string; createdAt: Date }[] = [];
    return {
      library: {
        withAssetLock: async (_id, work) => work(),
        exclusive: async (work) => work(),
        assertSources: vi.fn<Library['assertSources']>().mockResolvedValue([root]),
        sources: vi.fn<Library['sources']>().mockResolvedValue([root]),
        reconcile: vi.fn<Library['reconcile']>().mockResolvedValue(),
        pending: vi.fn<Library['pending']>().mockImplementation(async () => [...pending]),
        referenced: vi.fn<Library['referenced']>().mockResolvedValue(false),
        completeDeletion: vi.fn<Library['completeDeletion']>().mockImplementation(async (id) => {
          pending.splice(
            pending.findIndex((entry) => entry.id === id),
            1,
          );
        }),
        scheduleUploadDeletion: vi
          .fn<Library['scheduleUploadDeletion']>()
          .mockImplementation(async (taskId) => {
            pending.push({ id: 1, kind: 'upload', filePath: taskId, createdAt: new Date() });
          }),
        rememberPreviews: vi.fn<Library['rememberPreviews']>().mockResolvedValue(),
        rememberThumbnails: vi.fn<Library['rememberThumbnails']>().mockResolvedValue(),
      },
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
        .mockResolvedValue({ photoId: 'photo001', created: true, obsoleteThumbnails: [] }),
      filesWithin: vi.fn<WorkerRepository['filesWithin']>().mockResolvedValue([]),
      lookupFiles: vi.fn<WorkerRepository['lookupFiles']>().mockResolvedValue([]),
      photoState: vi.fn<WorkerRepository['photoState']>().mockResolvedValue('new'),
      findAsset: vi.fn<WorkerRepository['findAsset']>().mockResolvedValue(null),
      requestedPreviews: vi.fn<WorkerRepository['requestedPreviews']>().mockResolvedValue([]),
      invalidatePreviews: vi.fn<WorkerRepository['invalidatePreviews']>().mockResolvedValue(),
      deferMissing: vi.fn<WorkerRepository['deferMissing']>().mockResolvedValue([]),
      previewCandidates: vi.fn<WorkerRepository['previewCandidates']>().mockResolvedValue([]),
      savePreviews: vi.fn<WorkerRepository['savePreviews']>().mockResolvedValue(true),
      metadataCandidates: vi.fn<WorkerRepository['metadataCandidates']>().mockResolvedValue([]),
      saveMetadata: vi.fn<WorkerRepository['saveMetadata']>().mockResolvedValue(true),
    };
  }

  it('enters job scope before checking task ownership and never touches foreign work', async () => {
    const repo = repository();
    vi.mocked(repo.findTask).mockImplementation(async () => {
      await Promise.resolve();
      expect(libraryId()).toBe(2);
      return null;
    });
    const run = createProcessor(repo, { appDataRoot: directory, storageDirs: [directory] }, logger);
    await expect(
      run(
        { type: 'scan', libraryId: 2, sourceVersions, taskId: 'task0001', photoDirs: [directory] },
        { attempt: 1, maxAttempts: 1, progress: vi.fn<JobContext['progress']>() },
      ),
    ).rejects.toThrow('does not exist');
    expect(repo.library.assertSources).not.toHaveBeenCalled();
    expect(repo.library.pending).not.toHaveBeenCalled();
    expect(repo.updateTask).not.toHaveBeenCalled();
  });

  it('scans only the managed originals for the job library', async () => {
    const media = join(directory, 'media');
    root.path = join(directory, '.dayr-private', 'family-1234abcd');
    root.managed = true;
    await mkdir(root.path, { recursive: true });
    await writeFile(join(directory, '.dayr-private', PRIVATE_MARKER), PRIVATE_MARKER_CONTENT);
    const filePath = await image('.dayr-private/family-1234abcd/image.png');
    await mkdir(join(root.path, '.DAYR-PRIVATE'));
    await image('.dayr-private/family-1234abcd/.DAYR-PRIVATE/nested.png');
    await image('unrelated.png');
    const repo = repository();
    const run = createProcessor(repo, { appDataRoot: media, storageDirs: [directory] }, logger);
    const job = { type: 'scan' as const, ...jobScope, taskId: 'task0001', photoDirs: [root.path] };
    const context = { attempt: 1, maxAttempts: 1, progress: vi.fn<JobContext['progress']>() };
    expect(await run(job, context)).toMatchObject({ total: 1, success: 1 });
    vi.mocked(repo.metadataCandidates).mockResolvedValue([
      { photoId: 'photo001', hash: await hashFile(filePath), PhotoFile: [{ filePath }] },
    ]);
    expect(await run({ ...job, type: 'metadata-refresh' }, context)).toMatchObject({ success: 1 });
    vi.mocked(repo.library.assertSources).mockResolvedValue([{ ...root, managed: false }]);
    await expect(run({ ...job, libraryId: 2 }, context)).rejects.toThrow('outside');
    expect(repo.saveImage).toHaveBeenCalledTimes(1);
  });

  it('does not collapse or misattribute a managed source when scanning its parent mount', async () => {
    const managed = {
      ...root,
      id: 8,
      managed: true,
      path: join(directory, '.dayr-private', 'family-1234abcd'),
    };
    await mkdir(managed.path, { recursive: true });
    await writeFile(join(directory, '.dayr-private', PRIVATE_MARKER), PRIVATE_MARKER_CONTENT);
    await image('.dayr-private/family-1234abcd/image.png');
    await image('outside.png');
    const repo = repository();
    vi.mocked(repo.library.assertSources).mockResolvedValue([root, managed]);
    const run = createProcessor(
      repo,
      { appDataRoot: join(directory, 'media'), storageDirs: [directory] },
      logger,
    );
    const result = await run(
      {
        type: 'scan',
        libraryId: 1,
        sourceVersions: [...sourceVersions, { id: 8, revision: 2 }],
        taskId: 'task0001',
        photoDirs: [directory, managed.path],
      },
      { attempt: 1, maxAttempts: 1, progress: vi.fn<JobContext['progress']>() },
    );
    expect(result.total).toBe(2);
    expect(repo.saveImage).toHaveBeenCalledWith(
      expect.anything(),
      [],
      expect.objectContaining({
        sourceId: managed.id,
        relativePath: 'image.png',
      }),
    );
  });

  it('shares content-addressed previews but not photo IDs across libraries', async () => {
    const file = await image();
    const prepare = createImageProcessor(join(directory, 'media'), logger);
    const [first, second] = await Promise.all(
      [1, 2].map((id) => withLibrary(id, () => prepare(file))),
    );
    expect(first.hash).toBe(second.hash);
    expect(first.photoId).not.toBe(second.photoId);
    expect(first.assetId).toBe(second.assetId);
    expect(first.thumbnails[0].filePath).toBe(second.thumbnails[0].filePath);
  });

  it('does not retry another library’s pending cleanup', async () => {
    const repo = createWorkerRepository({} as PrismaClient);
    await withLibrary(2, () => repo.library.scheduleUploadDeletion('task0001'));
    expect(await withLibrary(1, () => repo.library.pending())).toEqual([]);
    expect(await withLibrary(2, () => repo.library.pending())).toMatchObject([
      { kind: 'upload', filePath: 'task0001' },
    ]);
  });

  it('skips unchanged originals and verifies content without decoding on deep scans', async () => {
    const file = await image();
    const hash = await hashFile(file);
    const media = join(directory, 'media');
    const prepared = await createImageProcessor(media, logger)(file);
    const repo = repository();
    vi.mocked(repo.lookupFiles).mockResolvedValue([
      {
        filePath: file,
        sourceId: root.id,
        missingSince: null,
        ...(await fileStamp(file)),
        Photo: { hash, trashedAt: null, Thumbnail: prepared.thumbnails },
      },
    ]);
    const run = createProcessor(repo, { appDataRoot: media, storageDirs: [directory] }, logger);
    const job = {
      type: 'scan',
      ...jobScope,
      taskId: 'task0001',
      photoDirs: [directory],
    } as const;
    const context = { attempt: 1, maxAttempts: 1, progress: vi.fn<JobContext['progress']>() };
    await expect(run({ ...job, photoDirs: [directory] }, context)).resolves.toMatchObject({
      skipped: 1,
    });
    expect(repo.photoState).not.toHaveBeenCalled();
    expect(repo.saveImage).not.toHaveBeenCalled();
    expect(repo.invalidatePreviews).not.toHaveBeenCalled();
    await rm(join(media, 'thumbnails', prepared.thumbnails[0].filePath));
    vi.mocked(repo.photoState).mockResolvedValue('active');
    await run({ ...job, photoDirs: [directory], deep: true }, context);
    expect(repo.photoState).not.toHaveBeenCalled();
    expect(repo.invalidatePreviews).toHaveBeenCalledWith(hash);
    expect(repo.library.rememberPreviews).not.toHaveBeenCalled();
    expect(repo.saveImage).not.toHaveBeenCalled();
    vi.mocked(repo.lookupFiles).mockResolvedValue([
      {
        filePath: file,
        sourceId: root.id,
        missingSince: null,
        ...(await fileStamp(file)),
        Photo: { hash: '0'.repeat(32), trashedAt: null, Thumbnail: prepared.thumbnails },
      },
    ]);
    await run({ ...job, photoDirs: [directory], deep: true }, context);
    expect(repo.photoState).toHaveBeenCalledWith(hash);
    expect(repo.saveImage).toHaveBeenCalledOnce();
  });

  it.each(['new', 'active', 'trashed'])(
    'indexes a rediscovered original without restoring trash when content is %s',
    async (state) => {
      const filePath = await image('renamed.png');
      const upsert = vi.fn<PrismaClient['photoFile']['upsert']>();
      const tx = {
        mediaAsset: { upsert: vi.fn<PrismaClient['mediaAsset']['upsert']>() },
        photo: {
          findUnique: async () =>
            state === 'new'
              ? null
              : { photoId: 'photo001', trashedAt: state === 'trashed' ? new Date() : null },
          create: async () => ({ photoId: 'photo001' }),
        },
        photoFile: { upsert },
      };
      const db = databaseRepository(tx);
      const repo = { ...repository(), saveImage: db.saveImage, photoState: db.photoState };
      const run = createProcessor(
        repo,
        { appDataRoot: join(directory, 'media'), storageDirs: [directory] },
        logger,
      );
      await expect(
        run(
          { type: 'scan', ...jobScope, taskId: 'task0001', photoDirs: [directory] },
          { attempt: 1, maxAttempts: 1, progress: vi.fn<JobContext['progress']>() },
        ),
      ).resolves.toMatchObject({
        skipped: state === 'new' ? 0 : 1,
        success: state === 'new' ? 1 : 0,
        failed: 0,
      });
      expect(upsert).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          create: expect.objectContaining({
            filePath,
            relativePath: 'renamed.png',
            Photo: { connect: { libraryId: 1, photoId: 'photo001' } },
          }),
        }),
      );
      expect(repo.library.rememberPreviews).toHaveBeenCalledTimes(state === 'new' ? 1 : 0);
    },
  );

  it('skips linking a photo purged between scan lookup and commit', async () => {
    await image();
    const tx = {
      photo: { findUnique: async () => null, create: vi.fn<PrismaClient['photo']['create']>() },
      photoFile: { upsert: vi.fn<PrismaClient['photoFile']['upsert']>() },
    };
    const repo = repository();
    repo.saveImage = databaseRepository(tx).saveImage;
    vi.mocked(repo.photoState).mockResolvedValue('trashed');
    const run = createProcessor(
      repo,
      { appDataRoot: join(directory, 'media'), storageDirs: [directory] },
      logger,
    );
    await expect(
      run(
        { type: 'scan', ...jobScope, taskId: 'task0001', photoDirs: [directory] },
        { attempt: 1, maxAttempts: 1, progress: vi.fn<JobContext['progress']>() },
      ),
    ).resolves.toMatchObject({ skipped: 1, success: 0, failed: 0 });
    expect(tx.photo.create).not.toHaveBeenCalled();
    expect(tx.photoFile.upsert).not.toHaveBeenCalled();
    expect(repo.library.rememberPreviews).not.toHaveBeenCalled();
  });

  it('reports an unavailable HEIC decoder without affecting regular image imports', async () => {
    vi.stubEnv('DAYR_HEIC_PATH', join(directory, 'missing-dayr-heic'));
    const file = join(directory, 'photo.heic');
    await writeFile(file, heic);
    const prepare = createImageProcessor(join(directory, 'media'), logger);
    await expect(prepare(file).catch((error: unknown) => taskErrorCode(error))).resolves.toBe(
      'heicDecoder',
    );
    expect((await prepare(await image())).thumbnails[0].format).toBe('avif');
  });

  it.skipIf(!process.env['DAYR_HEIC_PATH'])(
    'uses the same oriented HEIC pixels for posters and face input',
    async () => {
      const file = join(directory, 'staged upload');
      const rotated = Buffer.from(heic);
      rotated[rotated.indexOf('irot') + 4] = 1;
      await writeFile(file, rotated);
      const result = await createImageProcessor(join(directory, 'media'), logger)(file);
      expect(result).toMatchObject({
        width: 64,
        height: 96,
        thumbnails: [{ width: 64, height: 96, format: 'avif' }],
      });
      const raw = await (
        await openStill(file)
      )
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      expect(raw.info).toMatchObject({ width: 64, height: 96, channels: 3 });
      expect(raw.data[0]).toBeGreaterThan(220);
      expect(await readFile(file)).toEqual(rotated);
    },
  );

  it('uses byte size first, checks frame budgets and includes the exact boundaries', () => {
    const mib = 1024 ** 2;
    const small = {
      format: 'gif',
      width: 800,
      height: 400,
      pages: 100,
      delay: Array(100).fill(100),
    } as const;
    expect(animationPlan(small, mib)).toBe('copy');
    expect(animationPlan(small, mib + 1)).toBe('encode');
    expect(animationPlan({ ...small, width: 801 }, 100)).toBe('encode');
    expect(animationPlan({ ...small, pages: 101, delay: Array(101).fill(50) }, 100)).toBe('encode');
    expect(animationPlan({ ...small, delay: Array(100).fill(101) }, 100)).toBe('encode');
    expect(animationPlan({ ...small, pages: 300, delay: Array(300).fill(100) }, 50 * mib)).toBe(
      'encode',
    );
    expect(animationPlan(small, 50 * mib + 1)).toBe('limited');
    expect(animationPlan({ ...small, pages: 301, delay: Array(301).fill(50) }, 100)).toBe(
      'limited',
    );
    expect(animationPlan({ ...small, width: 1000, height: 1001 }, 100)).toBe('limited');
    expect(animationPlan({ ...small, delay: Array(100).fill(301) }, 100)).toBe('limited');
  });

  it.each(['gif', 'webp'] as const)(
    'keeps a static poster and backfills a small animated %s',
    async (format) => {
      const media = join(directory, 'media');
      const pixels = Buffer.alloc(8 * 8 * 3 * 2, 255);
      pixels.fill(0, 0, pixels.length / 2);
      const file = join(directory, `motion.${format}`);
      const frames = sharp(pixels, { raw: { width: 8, height: 16, channels: 3, pageHeight: 8 } });
      await frames[format]({ delay: [120, 230], loop: 2 }).toFile(file);
      const prepare = createImageProcessor(media, logger);
      const basic = await prepare(file, { basic: true });
      expect(basic.previewVersion).toBe(0);
      expect(basic.thumbnails.map((entry) => entry.type)).toEqual(['sm']);
      const poster = await sharp(
        join(media, 'thumbnails', basic.thumbnails[0].filePath),
      ).metadata();
      expect(poster).toMatchObject({ compression: 'av1', width: 8, height: 8 });
      expect(poster.pages ?? 1).toBe(1);

      const complete = await prepare(file);
      const [still, animation] = complete.thumbnails;
      expect(still).toEqual(basic.thumbnails[0]);
      expect(animation).toMatchObject({ type: 'an', format, width: 8, height: 8 });
      expect(await readFile(join(media, 'thumbnails', animation.filePath))).toEqual(
        await readFile(file),
      );
      const decoded = sharp(join(media, 'thumbnails', animation.filePath), { animated: true });
      expect(await decoded.metadata()).toMatchObject({
        format,
        pages: 2,
        delay: [120, 230],
        loop: 2,
      });
      const raw = await decoded.removeAlpha().raw().toBuffer();
      expect(raw[0]).toBeLessThan(10);
      expect(raw[8 * 8 * 3]).toBeGreaterThan(245);
    },
  );

  it('encodes wider animated GIFs once as bounded WebP and preserves timing', async () => {
    const file = join(directory, 'wide.gif');
    const pixels = Buffer.alloc(1600 * 16 * 3, 255);
    pixels.fill(0, 0, pixels.length / 2);
    await sharp(pixels, { raw: { width: 1600, height: 16, channels: 3, pageHeight: 8 } })
      .gif({ delay: [100, 200], loop: 3 })
      .toFile(file);
    const media = join(directory, 'media');
    const result = await createImageProcessor(media, logger)(file);
    const animations = result.thumbnails.filter((tier) => tier.type === 'an');
    expect(animations).toHaveLength(1);
    expect(animations[0]).toMatchObject({ width: 1280, height: 6, format: 'webp' });
    expect(await sharp(join(media, 'thumbnails', animations[0].filePath)).metadata()).toMatchObject(
      {
        format: 'webp',
        pages: 2,
        delay: [100, 200],
        loop: 3,
      },
    );
  });

  it('publishes only the poster and reports a partial task for overlong animations', async () => {
    const file = join(directory, 'long.gif');
    const pixels = Buffer.alloc(8 * 16 * 3, 255);
    pixels.fill(0, 0, pixels.length / 2);
    await sharp(pixels, { raw: { width: 8, height: 16, channels: 3, pageHeight: 8 } })
      .gif({ delay: [20000, 20000] })
      .toFile(file);
    const repo = repository();
    vi.mocked(repo.previewCandidates).mockResolvedValue([
      { photoId: 'photo001', hash: await hashFile(file), PhotoFile: [{ filePath: file }] },
    ]);
    const run = createProcessor(
      repo,
      { appDataRoot: join(directory, 'media'), storageDirs: [directory] },
      logger,
    );
    await run(
      { ...jobScope, taskId: 'task0001', type: 'preview', photoDirs: [directory] },
      { attempt: 1, maxAttempts: 1, progress: vi.fn<JobContext['progress']>() },
    );
    const saved = vi.mocked(repo.savePreviews).mock.calls[0][1];
    expect(saved.thumbnails.map((tier) => tier.type)).toEqual(['sm']);
    expect(saved.previewVersion).toBeGreaterThan(1);
    expect(repo.updateTask).toHaveBeenLastCalledWith('task0001', {
      status: 'partial',
      errorCode: 'animationLimit',
      errorItem: 'photo001',
    });
  });

  it('does not mark a single-frame GIF for animation maintenance', async () => {
    const file = join(directory, 'still.gif');
    await sharp(await image())
      .gif()
      .toFile(file);
    const prepare = createImageProcessor(join(directory, 'media'), logger);
    expect((await prepare(file, { basic: true })).previewVersion).toBeGreaterThan(0);
    expect((await prepare(file)).thumbnails.map((entry) => entry.type)).toEqual(['sm']);
  });

  it('publishes only the basic tier on import and fills larger previews separately', async () => {
    const file = join(directory, 'large.png');
    await sharp({ create: { width: 700, height: 350, channels: 3, background: 'red' } })
      .png()
      .toFile(file);
    const repo = repository();
    const run = createProcessor(
      repo,
      { appDataRoot: join(directory, 'media'), storageDirs: [directory] },
      logger,
    );
    const job = { ...jobScope, taskId: 'task0001', photoDirs: [directory] };
    const context = { attempt: 1, maxAttempts: 1, progress: vi.fn<JobContext['progress']>() };
    await run({ ...job, type: 'scan' }, context);
    expect(repo.saveImage).toHaveBeenCalledWith(
      expect.objectContaining({ thumbnails: [expect.objectContaining({ type: 'sm' })] }),
      [],
      expect.anything(),
    );
    const basic = vi.mocked(repo.saveImage).mock.calls[0][0];
    if (!('thumbnails' in basic)) throw new Error('Expected a newly imported image');
    const blurHash = basic.blurHash.slice(0, -1) + (basic.blurHash.endsWith('0') ? '1' : '0');
    const cached = {
      id: basic.assetId,
      width: basic.width,
      height: basic.height,
      fileSize: basic.fileSize,
      blurHash,
      thumbnails: basic.thumbnails,
      complete: false,
      previewVersion: 0,
      metadataVersion: 3,
      animationLimited: false,
      shotTime: null,
      shotLocal: null,
      shotOffsetMinutes: null,
      captureTimeSource: 'modified' as const,
      cameraMake: null,
      cameraModel: null,
      iso: null,
      exposureTime: null,
      fNumber: null,
      gpsLatitude: null,
      gpsLongitude: null,
    };
    vi.mocked(repo.findAsset).mockResolvedValue(cached);
    vi.mocked(repo.previewCandidates).mockResolvedValue([
      {
        photoId: 'photo001',
        hash: basic.hash,
        PhotoFile: [{ filePath: file }],
      },
    ]);
    await run({ ...job, type: 'preview', taskId: 'task0002' }, context);
    expect(repo.library.rememberPreviews).toHaveBeenCalledTimes(3);
    expect(vi.mocked(repo.savePreviews).mock.calls[0][1].blurHash).toBe(blurHash);
    expect(vi.mocked(repo.savePreviews).mock.calls[0][1].thumbnails.map((t) => t.width)).toEqual([
      320, 640, 700,
    ]);
    expect(repo.saveImage).toHaveBeenCalledOnce();
    await run({ ...job, type: 'preview', taskId: 'task0003', force: true }, context);
    expect(repo.library.rememberPreviews).toHaveBeenCalledTimes(6);
    expect(vi.mocked(repo.savePreviews).mock.calls[1][1].blurHash).toBe(basic.blurHash);
    const path = join(directory, 'media', 'thumbnails', basic.thumbnails[0].filePath);
    const bytes = await readFile(path);
    await writeFile(path, Buffer.alloc(bytes.length));
    await run({ ...job, type: 'preview', taskId: 'task0004' }, context);
    expect(await readFile(path)).toEqual(bytes);
    expect(vi.mocked(repo.savePreviews).mock.calls[2][1].blurHash).toBe(basic.blurHash);
  });

  it('retains full chroma for small JPEG previews and subsamples large ones', async () => {
    const file = join(directory, 'photo.jpg');
    await sharp({ create: { width: 1400, height: 700, channels: 3, background: 'red' } })
      .jpeg()
      .toFile(file);
    const media = join(directory, 'media');
    const result = await createImageProcessor(media, logger)(file);
    for (const t of result.thumbnails) {
      const expected = await sharp(file)
        .rotate()
        .resize({ width: t.width, height: t.width, fit: 'inside', withoutEnlargement: true })
        .avif({
          quality: t.type === 'xl' ? 65 : 60,
          effort: 2,
          chromaSubsampling: t.type === 'sm' || t.type === 'md' ? '4:4:4' : '4:2:0',
        })
        .toBuffer();
      expect(await readFile(join(media, 'thumbnails', t.filePath))).toEqual(expected);
    }
  });

  it('defers automatic removals and never accepts an empty source automatically', async () => {
    const file = await image();
    const repo = repository();
    const missing = join(directory, 'missing.jpg');
    vi.mocked(repo.filesWithin).mockResolvedValue([{ filePath: file }, { filePath: missing }]);
    const run = createProcessor(
      repo,
      { appDataRoot: join(directory, 'media'), storageDirs: [directory] },
      logger,
    );
    const job = {
      type: 'scan' as const,
      ...jobScope,
      taskId: 'task0001',
      photoDirs: [directory],
      automatic: true,
      confirmEmpty: true,
    };
    const context = { attempt: 1, maxAttempts: 1, progress: vi.fn<JobContext['progress']>() };
    await run(job, context);
    expect(repo.deferMissing).toHaveBeenCalledWith([missing]);
    expect(repo.library.reconcile).toHaveBeenCalledWith([directory], [], sourceVersions);
    await rm(file);
    await expect(run(job, context)).rejects.toThrow('All indexed files');
    expect(repo.library.reconcile).toHaveBeenCalledOnce();
  });

  it('keeps the camera clock when inferring instants through a DST gap or overlap', () => {
    expect(captureTime('2026:03:08 02:30:00', undefined, 'America/New_York')).toEqual({
      local: new Date('2026-03-08T02:30:00Z'),
      shotTime: new Date('2026-03-08T07:30:00Z'),
      shotOffsetMinutes: null,
    });
    expect(captureTime('2026:11:01 01:30:00', undefined, 'America/New_York').shotTime).toEqual(
      new Date('2026-11-01T05:30:00Z'),
    );
  });

  it('uses modification time instead of guessing from a dated filename', async () => {
    const source = await image('IMG_20261116_120853_edit.png');
    const modified = new Date('2001-02-03T04:05:06Z');
    await utimes(source, modified, modified);
    const result = await createImageProcessor(join(directory, 'media'), logger)(source);
    expect(result.timelineAt).toEqual(modified);
    expect(result.exif.shotTime).toBeNull();
    expect(result.exif.captureTimeSource).toBe('modified');
    const refreshed = await readImageMetadata(source, result.hash, logger);
    expect(refreshed.exif.shotTime).toBeNull();
    expect(refreshed.exif.captureTimeSource).toBe('modified');
  });

  it('reads a split C2PA EXIF assertion before digitization and GPS', async () => {
    const box = (type: string, ...parts: Buffer[]) => {
      const bytes = Buffer.concat([Buffer.alloc(4), Buffer.from(type), ...parts]);
      bytes.writeUInt32BE(bytes.length);
      return bytes;
    };
    const group = (label: string, child: Buffer) =>
      box(
        'jumb',
        box(
          'jumd',
          Buffer.from(label === 'c2pa' ? 'c2pa' : 'json'),
          Buffer.alloc(12),
          Buffer.from(`\x03${label}\0`),
        ),
        child,
      );
    const date = box(
      'json',
      Buffer.from(JSON.stringify({ 'exif:DateTimeOriginal': '2026:11:16 12:07:47' })),
    );
    const store = group(
      'c2pa',
      group('urn:uuid:test', group('c2pa.assertions', group('stds.exif', date))),
    );
    const part = (sequence: number, payload: Buffer) => {
      const header = Buffer.from([0xff, 0xeb, 0, 0, 0x4a, 0x50, 0, 1, 0, 0, 0, sequence]);
      header.writeUInt16BE(payload.length + 10, 2);
      return Buffer.concat([header, payload]);
    };
    const jpeg = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } })
      .jpeg()
      .withExif({
        IFD2: { OffsetTimeOriginal: '+08:00', DateTimeDigitized: '2026:12:18 10:00:00' },
        IFD3: { GPSDateStamp: '2026:11:16', GPSTimeStamp: '4/1 7/1 42/1' },
      })
      .toBuffer();
    const source = join(directory, 'IMG_20261116_120853_edit.jpg');
    const content = Buffer.concat([
      jpeg.subarray(0, 2),
      part(1, store.subarray(0, -10)),
      part(2, Buffer.concat([store.subarray(0, 8), store.subarray(-10)])),
      jpeg.subarray(2),
    ]);
    await writeFile(source, content);
    const added = await createImageProcessor(join(directory, 'media'), logger)(source);
    const refreshed = await readImageMetadata(source, added.hash, logger);
    for (const item of [added, refreshed]) {
      expect(item.exif).toMatchObject({
        captureTimeSource: 'c2pa',
        shotOffsetMinutes: 480,
        shotTime: new Date('2026-11-16T04:07:47Z'),
      });
      expect(item.timelineLocal).toEqual(new Date('2026-11-16T12:07:47Z'));
    }
    expect(await readFile(source)).toEqual(content);
    content[content.indexOf('{"exif:')] = 0x21;
    await writeFile(source, content);
    expect(
      (await readImageMetadata(source, await hashFile(source), logger)).exif.captureTimeSource,
    ).toBe('digitized');
    expect(logger.warn).toHaveBeenCalledWith(
      expect.any(SyntaxError),
      expect.stringContaining('C2PA'),
    );
  });

  it('prefers valid EXIF over XMP and accepts an XMP timestamp with its own zone', async () => {
    const file = join(directory, 'photo.jpg');
    const xmp = `<x:xmpmeta xmlns:x="adobe:ns:meta/" xmlns:e="http://ns.adobe.com/exif/1.0/">
      <e:DateTimeOriginal>2022-01-01T00:30:12.123+05:45</e:DateTimeOriginal></x:xmpmeta>`;
    for (const valid of [true, false]) {
      await sharp({ create: { width: 8, height: 8, channels: 3, background: 'blue' } })
        .jpeg()
        .withExif({
          IFD2: {
            DateTimeOriginal: valid ? '2020:01:02 13:04:05' : '2020:02:31 00:00:00',
            OffsetTimeOriginal: '+08:00',
          },
        })
        .withXmp(xmp)
        .toFile(file);
      const { exif } = await readImageMetadata(file, await hashFile(file), logger);
      expect(exif.captureTimeSource).toBe(valid ? 'exif' : 'xmp');
      expect(exif.shotTime).toEqual(
        new Date(valid ? '2020-01-02T05:04:05Z' : '2021-12-31T18:45:12Z'),
      );
    }
  });

  it('uses GPS as UTC across midnight', async () => {
    const file = join(directory, 'IMG_20250913_190201.jpg');
    await sharp({ create: { width: 8, height: 8, channels: 3, background: 'green' } })
      .jpeg()
      .withExif({
        IFD2: { OffsetTimeOriginal: '+08:00' },
        IFD3: { GPSDateStamp: '2026:11:16', GPSTimeStamp: '19/1 7/1 475/10' },
      })
      .toFile(file);
    const gps = await readImageMetadata(file, await hashFile(file), logger);
    expect(gps.exif).toMatchObject({
      captureTimeSource: 'gps',
      shotTime: new Date('2026-11-16T19:07:47Z'),
    });
    expect(gps.timelineLocal).toEqual(new Date('2026-11-17T03:07:47Z'));
  });

  it('orients images, deduplicates small AVIF previews and preserves scanned originals', async () => {
    const source = join(directory, 'rotated.jpg');
    await sharp({ create: { width: 80, height: 40, channels: 3, background: '#00ff00' } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .withExif({
        IFD0: { Make: 'Test Camera', Model: 'Test Model' },
        IFD2: {
          ExposureTime: '1/125',
          FNumber: '28/10',
          DateTimeOriginal: '2020:05:06 00:30:00',
          OffsetTimeOriginal: '+05:45',
        },
        IFD3: {
          GPSLatitude: '10/1 15/1 0/1',
          GPSLatitudeRef: 'S',
          GPSLongitude: '22/1 30/1 0/1',
          GPSLongitudeRef: 'W',
        },
      })
      .toFile(source);
    const original = await readFile(source);
    const result = await createImageProcessor(join(directory, 'media'), logger)(source);

    expect(result.ratio).toBe(0.5);
    expect(result.timelineAt).toEqual(new Date('2020-05-05T18:45:00Z'));
    expect(result.timelineLocal).toEqual(new Date('2020-05-06T00:30:00Z'));
    expect(result.exif.shotOffsetMinutes).toBe(345);
    expect(result).toMatchObject({ width: 40, height: 80, fileSize: BigInt(original.length) });
    expect(result.exif).toMatchObject({
      cameraMake: 'Test Camera',
      cameraModel: 'Test Model',
      exposureTime: 1 / 125,
      fNumber: 2.8,
      gpsLatitude: -10.25,
      gpsLongitude: -22.5,
      metadataVersion: 3,
    });
    expect(result.blurHash).toHaveLength(28);
    expect(result.thumbnails.map(({ type }) => type)).toEqual(['sm']);
    for (const thumbnail of result.thumbnails) {
      const metadata = await sharp(
        join(directory, 'media', 'thumbnails', thumbnail.filePath),
      ).metadata();
      expect(metadata.format).toBe('heif');
      expect(metadata.compression).toBe('av1');
      expect(metadata.width).toBe(40);
      expect(metadata.height).toBe(80);
    }
    expect(await readFile(source)).toEqual(original);
    expect(logger.warn).not.toHaveBeenCalled();
    const scan = await collectImages([directory], [join(directory, 'media', 'thumbnails')]);
    expect(scan.files).toEqual([source]);
  });

  it.each([
    ['undefined GPS fractions', { GPSLatitude: '0/0 0/0 0/0', GPSLongitude: '0/0 0/0 0/0' }],
    [
      'out-of-range latitude',
      {
        GPSLatitude: '92/1 0/1 0/1',
        GPSLatitudeRef: 'N',
        GPSLongitude: '20/1 0/1 0/1',
        GPSLongitudeRef: 'E',
      },
    ],
  ] as const)('keeps valid EXIF on import and refresh despite %s', async (_, gps) => {
    const source = join(directory, 'invalid-gps.jpg');
    await sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } })
      .withExif({
        IFD0: { Make: 'Test Camera' },
        IFD2: {
          DateTimeOriginal: '2020:05:06 00:30:00',
          OffsetTimeOriginal: '+08:00',
          ExposureTime: '1/125',
        },
        IFD3: gps,
      })
      .jpeg()
      .toFile(source);
    const imported = await createImageProcessor(join(directory, 'media'), logger)(source);
    const refreshed = await readImageMetadata(source, imported.hash, logger);
    expect(imported.exif.shotTime).toEqual(new Date('2020-05-05T16:30:00Z'));
    for (const { exif } of [imported, refreshed]) {
      expect(exif).toMatchObject({
        cameraMake: 'Test Camera',
        exposureTime: 1 / 125,
        gpsLatitude: null,
        gpsLongitude: null,
        metadataVersion: 3,
      });
    }
    expect(logger.warn).toHaveBeenCalledWith(
      expect.any(RangeError),
      expect.stringContaining('GPS'),
    );
  });

  it('backfills only missing GPS pairs from matching originals without rendering previews', async () => {
    const source = join(directory, 'gps.jpg');
    await sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } })
      .withExif({
        IFD0: { Make: 'Do not backfill this' },
        IFD3: {
          GPSLatitude: '0/1 0/1 0/1',
          GPSLatitudeRef: 'N',
          GPSLongitude: '3/1 30/1 0/1',
          GPSLongitudeRef: 'E',
        },
      })
      .jpeg()
      .toFile(source);
    const hash = await hashFile(source);
    const plain = await image();
    const file = (filePath: string) => ({ filePath, sourceId: root.id });
    const findMany = vi
      .fn<() => Promise<unknown[]>>()
      .mockResolvedValueOnce([
        {
          id: 1,
          photoId: 'photo001',
          hash,
          PhotoFile: [file(join(directory, 'gone')), file(source)],
        },
        { id: 2, photoId: 'photo002', hash: await hashFile(plain), PhotoFile: [file(plain)] },
        { id: 3, photoId: 'photo003', hash: '0'.repeat(32), PhotoFile: [file(source)] },
      ])
      .mockResolvedValue([]);
    const update = vi.fn<(input: unknown) => Promise<void>>();
    const client = {
      photo: { findMany, findUnique: async () => ({ id: 1 }), update },
    } as unknown as PrismaClient;
    const result = await backfillGps(
      client,
      repository().library,
      { appDataRoot: join(directory, 'media'), storageDirs: [directory] },
      logger,
    );
    expect(result).toEqual({ updated: 1, skipped: 1, failed: 1 });
    const gps = { gpsLatitude: 0, gpsLongitude: 3.5 };
    expect(update).toHaveBeenCalledExactlyOnceWith({
      where: expect.objectContaining({
        libraryId: 1,
        trashedAt: null,
        photoId: 'photo001',
        hash,
        OR: [{ Exif: null }, { Exif: { gpsLatitude: null, gpsLongitude: null } }],
      }),
      data: { Exif: { upsert: { create: gps, update: gps } } },
    });
    expect(await hashFile(source)).toBe(hash);
    expect((await readdir(directory)).sort()).toEqual(['gps.jpg', 'image.png']);
  });

  it('updates only metadata, tries another indexed original, and reports unreadable photos', async () => {
    const source = await image();
    const hash = await hashFile(source);
    const repo = repository();
    vi.mocked(repo.metadataCandidates).mockResolvedValue([
      {
        photoId: 'photo001',
        hash,
        PhotoFile: [{ filePath: join(directory, 'missing.jpg') }, { filePath: source }],
      },
      { photoId: 'photo002', hash: '0'.repeat(32), PhotoFile: [{ filePath: source }] },
    ]);
    const result = await createProcessor(
      repo,
      { appDataRoot: join(directory, 'media'), storageDirs: [directory] },
      logger,
    )(
      { type: 'metadata-refresh', ...jobScope, taskId: 'task0001', photoDirs: [directory] },
      { attempt: 1, maxAttempts: 3, progress: vi.fn<JobContext['progress']>() },
    );
    expect(result).toEqual({ total: 2, processed: 2, success: 1, failed: 1, skipped: 0 });
    expect(repo.saveMetadata).toHaveBeenCalledExactlyOnceWith('photo001', hash, {
      width: 80,
      height: 40,
      fileSize: BigInt((await readFile(source)).length),
      exif: expect.objectContaining({ exposureTime: null, fNumber: null, metadataVersion: 3 }),
    });
    expect(repo.saveImage).not.toHaveBeenCalled();
    expect(repo.library.reconcile).not.toHaveBeenCalled();
    expect(repo.library.rememberPreviews).not.toHaveBeenCalled();
    expect(await readdir(directory)).toEqual(['image.png']);
    expect(repo.updateTask).toHaveBeenLastCalledWith('task0001', {
      status: 'partial',
      errorCode: 'metadata',
      errorItem: 'photo002',
    });
    expect(logger.error).toHaveBeenCalledWith(
      expect.any(Error),
      'Metadata refresh failed: photo002',
    );
  });

  it('rejects symlink originals and preserves failed metadata instead of marking it extracted', async () => {
    const source = await image();
    const link = join(directory, 'linked.png');
    await symlink(source, link);
    await expect(readImageMetadata(link, await hashFile(source), logger)).rejects.toThrow(
      'Cannot read image metadata',
    );
    const repo = repository();
    vi.mocked(repo.metadataCandidates).mockResolvedValue([
      { photoId: 'photo001', hash: await hashFile(source), PhotoFile: [{ filePath: link }] },
    ]);
    const result = await createProcessor(
      repo,
      { appDataRoot: join(directory, 'media'), storageDirs: [directory] },
      logger,
    )(
      { type: 'metadata-refresh', ...jobScope, taskId: 'task0001', photoDirs: [directory] },
      { attempt: 1, maxAttempts: 3, progress: vi.fn<JobContext['progress']>() },
    );
    expect(result.failed).toBe(1);
    expect(repo.saveMetadata).not.toHaveBeenCalled();
    expect(repo.updateTask).toHaveBeenLastCalledWith('task0001', {
      status: 'failed',
      errorCode: 'metadata',
      errorItem: 'photo001',
    });
  });

  it('completes an empty metadata update without reading or rewriting photos', async () => {
    const repo = repository();
    const result = await createProcessor(
      repo,
      { appDataRoot: join(directory, 'media'), storageDirs: [directory] },
      logger,
    )(
      { type: 'metadata-refresh', ...jobScope, taskId: 'task0001', photoDirs: [directory] },
      { attempt: 1, maxAttempts: 3, progress: vi.fn<JobContext['progress']>() },
    );
    expect(result).toEqual({ total: 0, processed: 0, success: 0, failed: 0, skipped: 0 });
    expect(repo.saveMetadata).not.toHaveBeenCalled();
    expect(repo.updateTask).toHaveBeenLastCalledWith('task0001', { status: 'completed' });
  });

  it('generates the four AVIF bounding boxes for large input', async () => {
    const source = join(directory, 'large.png');
    await sharp({ create: { width: 3000, height: 1500, channels: 3, background: '#ffffff' } })
      .png()
      .toFile(source);
    const result = await createImageProcessor(join(directory, 'media'), logger)(source);
    expect(result.thumbnails.map(({ type, width, height }) => ({ type, width, height }))).toEqual([
      { type: 'sm', width: 320, height: 160 },
      { type: 'md', width: 640, height: 320 },
      { type: 'lg', width: 1280, height: 640 },
      { type: 'xl', width: 2560, height: 1280 },
    ]);
  });

  it('re-reads dimensions after a source is replaced at the same path', async () => {
    const cache = sharp.cache();
    sharp.cache({ memory: 256, files: 100, items: 1000 });
    try {
      const source = join(directory, 'replaced.jpg');
      const media = join(directory, 'media');
      await sharp({ create: { width: 1530, height: 2040, channels: 3, background: '#008000' } })
        .jpeg()
        .toFile(source);
      const resized = await sharp({
        create: { width: 959, height: 1279, channels: 3, background: '#ff0000' },
      })
        .jpeg()
        .toBuffer();
      const prepare = createImageProcessor(media, logger);
      const before = await prepare(source);
      expect(before.thumbnails.map(({ type }) => type)).toEqual(['sm', 'md', 'lg', 'xl']);
      await rm(join(media, 'thumbnails'), { recursive: true });
      await writeFile(join(directory, 'replacement.jpg'), resized);
      await rename(join(directory, 'replacement.jpg'), source);
      expect(await sharp(await readFile(source)).metadata()).toMatchObject({
        width: 959,
        height: 1279,
      });
      const after = await prepare(source);
      expect(after.hash).not.toBe(before.hash);
      expect(after.thumbnails.map(({ type, width, height }) => ({ type, width, height }))).toEqual([
        { type: 'sm', width: 240, height: 320 },
        { type: 'md', width: 480, height: 640 },
        { type: 'lg', width: 959, height: 1279 },
      ]);
      for (const thumbnail of after.thumbnails) {
        const stats = await sharp(join(media, 'thumbnails', thumbnail.filePath)).stats();
        expect(stats.channels[0].mean).toBeGreaterThan(240);
        expect(stats.channels[1].mean).toBeLessThan(20);
      }
    } finally {
      sharp.cache({ memory: cache.memory.max, files: cache.files.max, items: cache.items.max });
    }
  });

  it.each([
    [180, [180]],
    [320, [320]],
    [900, [320, 640, 900]],
    [1280, [320, 640, 1280]],
    [1800, [320, 640, 1280, 1800]],
  ] as const)('caps and deduplicates previews for a %i px source', async (size, expected) => {
    const source = join(directory, 'native.png');
    const pixels = Buffer.alloc(size * 30 * 3);
    for (let index = 0; index < pixels.length; index++) pixels[index] = (index * 17) % 251;
    await sharp(pixels, { raw: { width: size, height: 30, channels: 3 } })
      .png()
      .toFile(source);
    const result = await createImageProcessor(join(directory, 'media'), logger)(source);
    expect(result.thumbnails.map((thumbnail) => thumbnail.width)).toEqual(expected);
    for (const [index, thumbnail] of result.thumbnails.entries()) {
      const expectedBytes = await sharp(source)
        .rotate()
        .resize({
          width: thumbnail.width,
          height: thumbnail.width,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .avif({
          quality: index === result.thumbnails.length - 1 ? 65 : 60,
          effort: 2,
          chromaSubsampling: '4:4:4',
          bitdepth: 8,
        })
        .toBuffer();
      expect(await readFile(join(directory, 'media', 'thumbnails', thumbnail.filePath))).toEqual(
        expectedBytes,
      );
    }
  });

  it('removes replaced previews only after persistence succeeds', async () => {
    await image();
    const media = join(directory, 'media');
    const old = join(media, 'thumbnails', 'old.avif');
    await mkdir(join(media, 'thumbnails'), { recursive: true });
    await writeFile(old, 'legacy preview');
    const repo = repository();
    vi.mocked(repo.saveImage).mockImplementation(async () => {
      expect(await readFile(old, 'utf8')).toBe('legacy preview');
      vi.mocked(repo.library.pending).mockResolvedValue([
        {
          id: 1,
          kind: 'thumbnail',
          filePath: 'old.avif',
          createdAt: new Date(),
        },
      ]);
      return { photoId: 'photo001', created: false, obsoleteThumbnails: ['old.avif'] };
    });
    const run = createProcessor(
      repo,
      {
        appDataRoot: media,
        storageDirs: [directory],
      },
      logger,
    );
    await run(
      { type: 'scan', ...jobScope, taskId: 'task0001', photoDirs: [directory] },
      {
        attempt: 1,
        maxAttempts: 1,
        progress: vi.fn<JobContext['progress']>().mockResolvedValue(undefined),
      },
    );
    await expect(readFile(old)).rejects.toMatchObject({ code: 'ENOENT' });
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

  it('skips ignored subtrees and never reconciles ignored or unselected files', async () => {
    root.exclusions = ['temp'];
    await mkdir(join(directory, 'temp', 'nested'), { recursive: true });
    await image('temp/nested/ignored.png');
    await mkdir(join(directory, '.dayr-trash'));
    await image('.dayr-trash/moved.png');
    await mkdir(join(directory, '.DAYR-PRIVATE', 'other-1234abcd'), { recursive: true });
    await image('.DAYR-PRIVATE/other-1234abcd/private.png');
    await mkdir(join(directory, 'temp-backup'));
    const kept = await image('temp-backup/kept.png');
    const missing = join(directory, 'temp-backup/deleted.png');
    const repo = repository();
    vi.mocked(repo.filesWithin).mockResolvedValue([
      { filePath: kept },
      { filePath: missing },
      { filePath: join(directory, 'temp/nested/old.png') },
      { filePath: join(directory, '.DAYR-PRIVATE/other-1234abcd/missing.png') },
      { filePath: join(`${directory}-other`, 'old.png') },
    ]);
    const result = await createProcessor(
      repo,
      { appDataRoot: join(directory, 'media'), storageDirs: [directory] },
      logger,
    )(
      { type: 'scan', ...jobScope, taskId: 'task0001', photoDirs: [directory] },
      { attempt: 1, maxAttempts: 3, progress: vi.fn<JobContext['progress']>() },
    );
    expect(result).toMatchObject({ total: 1, success: 1 });
    expect(repo.filesWithin).toHaveBeenCalledExactlyOnceWith(root.id);
    expect(repo.saveImage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ filePath: kept }),
      [],
      expect.objectContaining({ sourceId: root.id, relativePath: 'temp-backup/kept.png' }),
    );
    expect(repo.library.reconcile).toHaveBeenCalledExactlyOnceWith(
      [directory],
      [missing],
      sourceVersions,
    );
  });

  it('stops stale empty scans before cleanup even with explicit confirmation', async () => {
    const repo = repository();
    vi.mocked(repo.library.assertSources)
      .mockResolvedValueOnce([root])
      .mockRejectedValueOnce(new SourceChangedError('Reconfigured'));
    await expect(
      createProcessor(
        repo,
        { appDataRoot: join(directory, 'media'), storageDirs: [directory] },
        logger,
      )(
        {
          type: 'scan',
          ...jobScope,
          taskId: 'task0001',
          photoDirs: [directory],
          confirmEmpty: true,
        },
        { attempt: 1, maxAttempts: 3, progress: vi.fn<JobContext['progress']>() },
      ),
    ).rejects.toMatchObject({ name: 'UnrecoverableError' });
    expect(repo.library.assertSources).toHaveBeenLastCalledWith([directory], sourceVersions);
    expect(repo.updateTask).toHaveBeenLastCalledWith('task0001', {
      status: 'failed',
      errorCode: 'sourceChanged',
    });
    expect(repo.library.pending).not.toHaveBeenCalled();
    expect(repo.library.reconcile).not.toHaveBeenCalled();
  });

  it('processes direct source paths and rejects jobs outside the worker storage allowlist', async () => {
    const source = await image();
    await mkdir(join(directory, 'media', 'uploads'), { recursive: true });
    await image('media/uploads/managed.png');
    const repo = repository();
    const process = createProcessor(
      repo,
      {
        appDataRoot: join(directory, 'media'),
        storageDirs: [directory],
      },
      logger,
    );
    const context = {
      attempt: 1,
      maxAttempts: 1,
      progress: vi.fn<JobContext['progress']>().mockResolvedValue(),
    };
    const result = await process(
      { type: 'scan', ...jobScope, taskId: 'task0001', photoDirs: [directory] },
      context,
    );
    expect(result.success).toBe(1);
    expect(result.total).toBe(1);
    expect(repo.saveImage).toHaveBeenCalledWith(
      expect.objectContaining({ filePath: source }),
      [],
      expect.objectContaining({
        sourceId: root.id,
        relativePath: 'image.png',
      }),
    );
    vi.mocked(repo.saveImage).mockClear();
    root.path = `${directory}-outside`;
    await expect(
      process(
        { type: 'scan', ...jobScope, taskId: 'task0002', photoDirs: [`${directory}-outside`] },
        context,
      ),
    ).rejects.toMatchObject({ kind: 'invalid' });
    expect(repo.saveImage).not.toHaveBeenCalled();
  });

  it('reports partial imports without reconciling missing files after image failures', async () => {
    const source = await image();
    await writeFile(join(directory, 'broken.jpg'), 'not an image');
    const repo = repository();
    const missing = join(directory, 'missing.png');
    vi.mocked(repo.filesWithin).mockResolvedValue([{ filePath: source }, { filePath: missing }]);
    const progress = vi.fn<JobContext['progress']>().mockResolvedValue(undefined);
    const process = createProcessor(
      repo,
      {
        appDataRoot: join(directory, 'media'),
        storageDirs: [directory],
      },
      logger,
    );

    const result = await process(
      { type: 'scan', ...jobScope, taskId: 'task0001', photoDirs: [directory] },
      {
        attempt: 1,
        maxAttempts: 3,
        progress,
      },
    );

    expect(result).toEqual({ total: 2, processed: 2, success: 1, failed: 1, skipped: 0 });
    expect(repo.updateTask).toHaveBeenLastCalledWith('task0001', { status: 'partial' });
    expect(repo.library.reconcile).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledOnce();
    expect(await readFile(source)).not.toHaveLength(0);
  });

  it('reconciles missing paths only when every image failure exceeds the pixel limit', async () => {
    const source = await image();
    const jpeg = await sharp(source).jpeg().toBuffer();
    // Set the JPEG frame dimensions without allocating a 100-megapixel image.
    const frame = jpeg.indexOf(Buffer.from([0xff, 0xc0]));
    expect(frame).toBeGreaterThan(0);
    jpeg.writeUInt16BE(10_001, frame + 5);
    jpeg.writeUInt16BE(10_000, frame + 7);
    const large = join(directory, 'large.jpg');
    await writeFile(large, jpeg);
    const missing = join(directory, 'missing.png');
    const repo = repository();
    vi.mocked(repo.filesWithin).mockResolvedValue([{ filePath: large }, { filePath: missing }]);
    const process = createProcessor(
      repo,
      { appDataRoot: join(directory, 'media'), storageDirs: [directory] },
      logger,
    );
    const scan = (taskId: string) =>
      process(
        { type: 'scan', ...jobScope, taskId, photoDirs: [directory] },
        {
          attempt: 1,
          maxAttempts: 1,
          progress: vi.fn<JobContext['progress']>().mockResolvedValue(),
        },
      );

    expect(await scan('task0001')).toMatchObject({ success: 1, failed: 1 });
    expect(repo.updateTask).toHaveBeenLastCalledWith('task0001', { status: 'partial' });
    expect(repo.library.reconcile).toHaveBeenCalledExactlyOnceWith(
      [directory],
      [missing],
      sourceVersions,
    );

    await writeFile(join(directory, 'broken.jpg'), 'not an image');
    expect(await scan('task0002')).toMatchObject({ failed: 2 });
    expect(repo.library.reconcile).toHaveBeenCalledTimes(1);
  });

  it('reconciles confirmed missing paths after a healthy complete scan', async () => {
    const source = await image();
    const missing = join(directory, 'missing.png');
    const repo = repository();
    vi.mocked(repo.filesWithin).mockResolvedValue([{ filePath: source }, { filePath: missing }]);
    const process = createProcessor(
      repo,
      {
        appDataRoot: join(directory, 'media'),
        storageDirs: [directory],
      },
      logger,
    );
    await process(
      { type: 'scan', ...jobScope, taskId: 'task0001', photoDirs: [directory] },
      {
        attempt: 1,
        maxAttempts: 1,
        progress: vi.fn<JobContext['progress']>().mockResolvedValue(),
      },
    );
    expect(repo.library.reconcile).toHaveBeenCalledExactlyOnceWith(
      [directory],
      [missing],
      sourceVersions,
    );
    expect(await readFile(source)).not.toHaveLength(0);
  });

  it('requires explicit confirmation when every indexed file disappeared', async () => {
    const repo = repository();
    const missing = join(directory, 'missing.jpg');
    vi.mocked(repo.filesWithin).mockResolvedValue([{ filePath: missing }]);
    const process = createProcessor(
      repo,
      {
        appDataRoot: join(directory, 'media'),
        storageDirs: [directory],
      },
      logger,
    );
    const context = {
      attempt: 1,
      maxAttempts: 1,
      progress: vi.fn<JobContext['progress']>().mockResolvedValue(),
    };
    await expect(
      process({ type: 'scan', ...jobScope, taskId: 'task0001', photoDirs: [directory] }, context),
    ).rejects.toThrow('confirmEmpty');
    expect(repo.library.reconcile).not.toHaveBeenCalled();
    await process(
      {
        type: 'scan',
        ...jobScope,
        taskId: 'task0002',
        photoDirs: [directory],
        confirmEmpty: true,
      },
      context,
    );
    expect(repo.library.reconcile).toHaveBeenCalledExactlyOnceWith(
      [directory],
      [missing],
      sourceVersions,
    );
  });

  it('detaches an indexed file replaced by a directory without deleting that directory', async () => {
    const source = await image();
    const replaced = join(directory, 'replaced.jpg');
    await mkdir(replaced);
    await writeFile(join(replaced, 'keep.txt'), 'user data');
    const repo = repository();
    vi.mocked(repo.filesWithin).mockResolvedValue([{ filePath: source }, { filePath: replaced }]);
    const process = createProcessor(
      repo,
      {
        appDataRoot: join(directory, 'media'),
        storageDirs: [directory],
      },
      logger,
    );
    await process(
      { type: 'scan', ...jobScope, taskId: 'task0001', photoDirs: [directory] },
      {
        attempt: 1,
        maxAttempts: 1,
        progress: vi.fn<JobContext['progress']>().mockResolvedValue(),
      },
    );
    expect(repo.library.reconcile).toHaveBeenCalledExactlyOnceWith(
      [directory],
      [replaced],
      sourceVersions,
    );
    expect(await readFile(join(replaced, 'keep.txt'), 'utf8')).toBe('user data');
  });

  it('does not publish an image when its source is removed during preparation', async () => {
    await image();
    const repo = repository();
    vi.mocked(repo.library.assertSources)
      .mockResolvedValueOnce([root])
      .mockResolvedValueOnce([root])
      .mockRejectedValueOnce(new SourceChangedError('Content source changed'));
    const process = createProcessor(
      repo,
      {
        appDataRoot: join(directory, 'media'),
        storageDirs: [directory],
      },
      logger,
    );
    await expect(
      process(
        { type: 'scan', ...jobScope, taskId: 'task0001', photoDirs: [directory] },
        {
          attempt: 1,
          maxAttempts: 1,
          progress: vi.fn<JobContext['progress']>().mockResolvedValue(),
        },
      ),
    ).rejects.toThrow('Content source changed');
    expect(repo.saveImage).not.toHaveBeenCalled();
    expect(repo.library.reconcile).not.toHaveBeenCalled();
  });

  it('reports partial completion if index work succeeds but resource cleanup fails', async () => {
    const source = await image();
    const repo = repository();
    const media = join(directory, 'media');
    await mkdir(join(media, 'thumbnails', 'blocked.avif'), { recursive: true });
    vi.mocked(repo.library.pending).mockResolvedValue([
      {
        id: 1,
        kind: 'thumbnail',
        filePath: 'blocked.avif',
        createdAt: new Date(),
      },
    ]);
    const process = createProcessor(repo, { appDataRoot: media, storageDirs: [directory] }, logger);
    const result = await process(
      { type: 'scan', ...jobScope, taskId: 'task0001', photoDirs: [directory] },
      {
        attempt: 1,
        maxAttempts: 1,
        progress: vi.fn<JobContext['progress']>().mockResolvedValue(),
      },
    );
    expect(result).toMatchObject({ success: 1, failed: 0 });
    expect(repo.updateTask).toHaveBeenLastCalledWith('task0001', { status: 'partial' });
    expect(logger.warn).toHaveBeenCalled();
    expect(repo.library.completeDeletion).not.toHaveBeenCalled();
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
          appDataRoot: join(directory, 'media'),
          storageDirs: [directory],
        },
        logger,
      );

      await expect(
        process(
          { type: 'scan', ...jobScope, taskId: 'task0001', photoDirs: [directory] },
          {
            attempt,
            maxAttempts: 3,
            progress: vi.fn<JobContext['progress']>().mockResolvedValue(undefined),
          },
        ),
      ).rejects.toBe(error);

      expect(repo.updateTask).toHaveBeenLastCalledWith('task0001', { status });
      expect(repo.library.reconcile).not.toHaveBeenCalled();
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
        appDataRoot: join(directory, 'media'),
        storageDirs: [directory],
      },
      logger,
    );
    await expect(
      process(
        {
          type: 'upload',
          ...jobScope,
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

  it.each(['trashed', 'active'] as const)(
    'rejects a trashed upload even if initially %s',
    async (state) => {
      const media = join(directory, 'media');
      const targetDir = join(directory, 'photos');
      await mkdir(join(media, 'uploads', 'task0001'), { recursive: true });
      await mkdir(targetDir);
      await image('media/uploads/task0001/file0001');
      const repo = repository();
      root.path = targetDir;
      vi.mocked(repo.photoState).mockResolvedValue(state);
      const tx = {
        $queryRaw: async () => [],
        photo: { findUnique: async () => ({ photoId: 'photo001', trashedAt: new Date() }) },
      };
      repo.saveImage = databaseRepository(tx).saveImage;
      const run = createProcessor(repo, { appDataRoot: media, storageDirs: [targetDir] }, logger);
      await expect(
        run(
          {
            type: 'upload',
            ...jobScope,
            taskId: 'task0001',
            targetDir,
            files: [{ name: 'blocked.png', path: 'file0001' }],
            albumIds: [],
          },
          { attempt: 1, maxAttempts: 1, progress: vi.fn<JobContext['progress']>() },
        ),
      ).resolves.toMatchObject({ failed: 1, success: 0 });
      expect(repo.updateTask).toHaveBeenCalledWith(
        'task0001',
        expect.objectContaining({
          status: 'failed',
          errorCode: 'uploadConflict',
          errorItem: 'blocked.png',
        }),
      );
      expect(await readdir(targetDir)).toEqual([]);
    },
  );

  it.each(['new', 'duplicate'])(
    'cancels pending moves for the uploaded path and hash at a %s destination',
    async (state) => {
      const media = join(directory, 'media');
      const targetDir = join(directory, 'photos');
      await mkdir(join(media, 'uploads', 'task0001'), { recursive: true });
      await mkdir(targetDir);
      const file = await image('media/uploads/task0001/file0001');
      const hash = await hashFile(file);
      const filePath = join(targetDir, 'original.png');
      const duplicate = state === 'duplicate';
      if (duplicate) await writeFile(filePath, await readFile(file));
      const photo = { photoId: 'photo001', trashedAt: null };
      const tx = {
        $queryRaw: async () => [],
        photo: { findUnique: async () => (duplicate ? photo : null), create: async () => photo },
        mediaAsset: { upsert: vi.fn<PrismaClient['mediaAsset']['upsert']>() },
        photoFile: { upsert: vi.fn<PrismaClient['photoFile']['upsert']>() },
        fileDeletion: { updateMany: vi.fn<PrismaClient['fileDeletion']['updateMany']>() },
      };
      root.path = targetDir;
      const db = databaseRepository(tx);
      const repo = { ...repository(), saveImage: db.saveImage, photoState: db.photoState };
      const run = createProcessor(repo, { appDataRoot: media, storageDirs: [targetDir] }, logger);
      await expect(
        run(
          {
            type: 'upload',
            ...jobScope,
            taskId: 'task0001',
            targetDir,
            files: [{ name: 'original.png', path: 'file0001' }],
            albumIds: [],
          },
          { attempt: 1, maxAttempts: 1, progress: vi.fn<JobContext['progress']>() },
        ),
      ).resolves.toMatchObject({
        success: duplicate ? 0 : 1,
        skipped: duplicate ? 1 : 0,
        failed: 0,
      });
      expect(tx.photoFile.upsert).toHaveBeenCalledOnce();
      expect(tx.fileDeletion.updateMany).toHaveBeenCalledExactlyOnceWith({
        where: { libraryId: 1, hash, filePath, status: 'pending' },
        data: expect.objectContaining({ status: 'failed' }),
      });
      expect(await hashFile(filePath)).toBe(hash);
    },
  );

  it('persists uploaded originals in the selected mapped directory and only cleans staging', async () => {
    const media = join(directory, 'media');
    const target = join(directory, 'photos', 'school');
    const staging = join(media, 'uploads', 'task0001');
    await mkdir(staging, { recursive: true });
    await mkdir(target, { recursive: true });
    const source = await image('media/uploads/task0001/file0001');
    const bytes = await readFile(source);
    const repo = repository();
    const saved = vi.fn<(target: object) => void>();
    vi.mocked(repo.saveImage).mockImplementation(async (_image, _albums, target) => {
      if (typeof target !== 'function') throw new Error('Expected a deferred upload');
      saved(await target());
      return { photoId: 'photo001', created: true, obsoleteThumbnails: [] };
    });
    root.path = join(directory, 'photos');
    const process = createProcessor(
      repo,
      {
        appDataRoot: media,
        storageDirs: [join(directory, 'photos')],
      },
      logger,
    );
    const result = await process(
      {
        type: 'upload',
        ...jobScope,
        taskId: 'task0001',
        targetDir: join(directory, 'photos', 'school'),
        files: [{ name: '../../escape.png', path: 'file0001' }],
        albumIds: ['album001'],
      },
      { attempt: 1, maxAttempts: 3, progress: vi.fn<JobContext['progress']>().mockResolvedValue() },
    );
    expect(result).toMatchObject({ success: 1, failed: 0 });
    const [persisted] = await readdir(target);
    expect(persisted).toBe('escape.png');
    expect(repo.updateTask).toHaveBeenCalledWith(
      'task0001',
      expect.objectContaining({ processed: 1, updated: 1 }),
    );
    expect(await readFile(join(target, persisted))).toEqual(bytes);
    expect(repo.saveImage).toHaveBeenCalledWith(
      expect.anything(),
      ['album001'],
      expect.any(Function),
    );
    expect(saved).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: join(target, persisted),
        sourceId: root.id,
        relativePath: `school/${persisted}`,
      }),
    );
    expect(await readdir(join(media, 'uploads'))).toEqual([]);
    expect((await readdir(media)).sort()).toEqual(['thumbnails', 'uploads']);
  });

  it.each(['removed', 'disabled', 'excluded'])(
    'rejects a queued upload to a %s source directory',
    async (change) => {
      const staging = join(directory, 'media', 'uploads', 'task0001');
      await mkdir(staging, { recursive: true });
      await image('media/uploads/task0001/file0001');
      const repo = repository();
      if (change === 'removed') vi.mocked(repo.library.sources).mockResolvedValue([]);
      if (change === 'disabled') root.enabled = false;
      if (change === 'excluded') root.exclusions = ['temp'];
      const targetDir = join(directory, 'temp', 'nested');
      await mkdir(targetDir, { recursive: true });
      const process = createProcessor(
        repo,
        {
          appDataRoot: join(directory, 'media'),
          storageDirs: [directory],
        },
        logger,
      );
      await expect(
        process(
          {
            type: 'upload',
            ...jobScope,
            taskId: 'task0001',
            targetDir,
            files: [{ name: 'image.png', path: 'file0001' }],
            albumIds: [],
          },
          { attempt: 1, maxAttempts: 1, progress: vi.fn<JobContext['progress']>() },
        ),
      ).rejects.toMatchObject({ name: 'UnrecoverableError' });
      expect(repo.saveImage).not.toHaveBeenCalled();
      expect(await readdir(targetDir)).toEqual([]);
      expect(await readdir(staging)).toEqual(['file0001']);
    },
  );

  it('preserves original names and resolves collisions without overwriting files or following links', async () => {
    const source = await image();
    const target = join(directory, 'photos');
    await mkdir(target);
    const { assetId } = await hashOriginal(source);
    const save = () => storeUpload(source, target, '旅行.PNG', assetId);
    const first = join(target, '旅行.PNG');
    expect(await save()).toBe(first);
    expect(await save()).toBe(first);
    await writeFile(first, 'existing user data');
    const renamed = join(target, `旅行_${assetId.slice(0, 8)}.PNG`);
    expect(await save()).toBe(renamed);
    expect(await save()).toBe(renamed);
    expect(await readFile(first, 'utf8')).toBe('existing user data');
    await rm(renamed);
    await symlink(source, renamed);
    expect(await save()).toBe(join(target, `旅行_${assetId.slice(0, 16)}.PNG`));
    expect(await storeUpload(source, target, '..\\bad:name.exe', assetId)).toBe(
      join(target, 'bad_name.png'),
    );
    expect(await storeUpload(source, target, 'another.png', assetId)).toBe(
      join(target, 'another.png'),
    );
  });
});
