import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, constants } from 'node:fs';
import { copyFile, lstat, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { encode } from 'blurhash';
import exifr from 'exifr';
import sharp, { type Metadata, type Sharp } from 'sharp';
import { z } from 'zod';

import { EXIF_METADATA_VERSION, libraryTimeZone } from '@day-r/db';
import { getAppDataPaths, MAX_STORAGE_PATH_BYTES } from '@day-r/queue';

import { calendarFields, resolveCapture } from './capture-time.ts';
import { openStill } from './media.ts';
import { PREVIEW_VERSION, type ImportedImage } from './repository.ts';
import { TaskFailure } from './task-error.ts';

export interface WorkerLogger {
  error(error: unknown, message: string): void;
  warn(error: unknown, message: string): void;
}

export class ImageInputError extends Error {}
export class ImagePixelLimitError extends ImageInputError {}

const MiB = 1024 * 1024;

export function animationPlan(
  metadata: Pick<Metadata, 'format' | 'pages' | 'delay' | 'width' | 'height'>,
  bytes: number,
) {
  const frames = metadata.pages ?? 1;
  if (frames < 2 || (metadata.format !== 'gif' && metadata.format !== 'webp')) return 'still';
  if (bytes > 50 * MiB || frames > 300 || metadata.width * metadata.height * frames > 100_000_000)
    return 'limited';
  const duration = metadata.delay?.reduce((sum, delay) => sum + delay, 0);
  if (duration === undefined || metadata.delay?.length !== frames || duration > 30_000)
    return 'limited';
  if (
    bytes <= MiB &&
    Math.max(metadata.width, metadata.height) <= 800 &&
    frames <= 100 &&
    duration <= 10_000
  )
    return 'copy';
  return 'encode';
}

const exifSchema = z.object({
  DateTimeOriginal: z.string().optional(),
  OffsetTimeOriginal: z.string().optional(),
  CreateDate: z.string().optional(),
  OffsetTimeDigitized: z.string().optional(),
  GPSDateStamp: z.string().optional(),
  GPSTimeStamp: z.array(z.number()).optional(),
  Make: z.string().max(50).optional(),
  Model: z.string().max(50).optional(),
  ISO: z.number().int().nonnegative().optional(),
  ExposureTime: z.number().positive().optional(),
  FNumber: z.number().positive().optional(),
});

// Cameras can write 0/0 GPS fractions that exifr decodes as NaN.
const gpsSchema = z
  .object({
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
  })
  .refine(({ latitude, longitude }) => (latitude === undefined) === (longitude === undefined));

export async function hashFile(path: string) {
  const hasher = createHash('md5');
  for await (const chunk of createReadStream(path)) hasher.update(chunk);
  return hasher.digest('hex');
}

export async function hashOriginal(path: string) {
  try {
    const local = createHash('md5');
    const global = createHash('sha256');
    for await (const chunk of createReadStream(path)) {
      local.update(chunk);
      global.update(chunk);
    }
    return { hash: local.digest('hex'), assetId: global.digest('hex') };
  } catch (cause) {
    throw new ImageInputError('Cannot hash original', { cause });
  }
}

export function checkIndexedPath(path: string) {
  if (Buffer.byteLength(path) > MAX_STORAGE_PATH_BYTES)
    throw new TaskFailure('pathLength', 'Photo path exceeds the indexed path byte limit');
}

export function fallbackTimeline(modifiedTime: Date) {
  return calendarFields(
    Temporal.Instant.fromEpochMilliseconds(modifiedTime.getTime())
      .toZonedDateTimeISO(libraryTimeZone)
      .toPlainDateTime(),
  );
}

export async function storeUpload(filePath: string, uploadDirectory: string, hash: string) {
  const metadata = await sharp(filePath, { limitInputPixels: 100_000_000 })
    .metadata()
    .catch((cause: unknown) => {
      throw new ImageInputError('Cannot read upload metadata', { cause });
    });
  const storedPath = join(uploadDirectory, `${hash}.${metadata.format}`);
  checkIndexedPath(storedPath);
  try {
    await copyFile(filePath, storedPath, constants.COPYFILE_EXCL);
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error;
    const existing = await lstat(storedPath);
    if (!existing.isFile() || existing.nlink !== 1 || (await hashFile(storedPath)) !== hash) {
      throw new TaskFailure(
        'uploadConflict',
        'Upload destination already exists with different content',
        { cause: error },
      );
    }
  }
  return storedPath;
}

async function extractExif(metadata: Metadata, filePath: string, logger: WorkerLogger) {
  const rawExif = metadata.exif;
  // Sharp prefixes its TIFF payload with the six-byte EXIF marker.
  const tiff = rawExif?.subarray(0, 6).equals(Buffer.from('Exif\0\0'))
    ? rawExif.subarray(6)
    : rawExif;
  const parsed: unknown = tiff
    ? await exifr.parse(tiff, {
        reviveValues: false,
        pick: [
          'DateTimeOriginal',
          'OffsetTimeOriginal',
          'CreateDate',
          'OffsetTimeDigitized',
          'GPSDateStamp',
          'GPSTimeStamp',
          'Make',
          'Model',
          'ISO',
          'ExposureTime',
          'FNumber',
          // exifr derives signed latitude/longitude after filtering the raw tags.
          'GPSLatitude',
          'GPSLatitudeRef',
          'GPSLongitude',
          'GPSLongitudeRef',
        ],
      })
    : undefined;
  const fields = exifSchema.safeParse(parsed ?? {});
  let exif: z.infer<typeof exifSchema>;
  if (fields.success) {
    exif = fields.data;
  } else {
    if (!parsed || typeof parsed !== 'object') throw fields.error;
    // One malformed tag (e.g. a GPS fraction with a zero denominator) must
    // not suppress an independent capture time or the remaining camera tags.
    const valid = new Map(Object.entries(parsed));
    for (const issue of fields.error.issues) valid.delete(String(issue.path[0]));
    logger.warn(fields.error, `Ignoring malformed EXIF tags: ${filePath}`);
    exif = exifSchema.parse(Object.fromEntries(valid));
  }
  const gps = gpsSchema.safeParse(parsed ?? {});
  if (!gps.success) {
    logger.warn(new RangeError('Invalid GPS pair'), `Ignoring invalid EXIF GPS: ${filePath}`);
  }
  const capture = await resolveCapture(exif, metadata, filePath, logger);
  if (exif.ISO !== undefined && exif.ISO > 32767) {
    logger.warn(
      new Error('ISO exceeds the database SmallInt range'),
      `ISO was not stored: ${filePath}`,
    );
  }
  return {
    capture,
    cameraMake: exif.Make ?? null,
    cameraModel: exif.Model ?? null,
    iso: exif.ISO !== undefined && exif.ISO <= 32767 ? exif.ISO : null,
    exposureTime: exif.ExposureTime ?? null,
    fNumber: exif.FNumber ?? null,
    gpsLatitude: gps.data?.latitude ?? null,
    gpsLongitude: gps.data?.longitude ?? null,
    metadataVersion: EXIF_METADATA_VERSION,
  };
}

function originalMetadata(metadata: Metadata, size: number) {
  const { width, height } = metadata.autoOrient;
  if (!width || !height) throw new ImageInputError('Image dimensions are missing');
  return { width, height, fileSize: BigInt(size) };
}

export async function readImageMetadata(
  filePath: string,
  expectedHash: string,
  logger: WorkerLogger,
) {
  try {
    const before = await lstat(filePath);
    if (!before.isFile()) throw new Error('Metadata source must be a regular file');
    if ((await hashFile(filePath)) !== expectedHash)
      throw new Error('Original content changed; scan the content source first');
    const metadata = await sharp(filePath, { limitInputPixels: 100_000_000 }).metadata();
    const { capture, ...exif } = await extractExif(metadata, filePath, logger);
    const after = await stat(filePath);
    if (before.ino !== after.ino || before.size !== after.size || before.mtimeMs !== after.mtimeMs)
      throw new Error('Image changed during metadata extraction; retry is required');
    return {
      ...originalMetadata(metadata, after.size),
      ...(capture && { timelineAt: capture.shotTime, timelineLocal: capture.local }),
      exif: {
        ...exif,
        shotTime: capture?.shotTime ?? null,
        shotOffsetMinutes: capture?.shotOffsetMinutes ?? null,
        captureTimeSource: capture?.source ?? ('modified' as const),
      },
    };
  } catch (error) {
    throw new ImageInputError(`Cannot read image metadata: ${filePath}`, { cause: error });
  }
}

export function createImageProcessor(
  mediaRoot: string,
  logger: WorkerLogger,
  remember?: (thumbnail: string, temporary: string) => Promise<void>,
) {
  // Content sources are mutable; cached file decoders can outlive an in-place replacement.
  sharp.cache(false);

  const paths = getAppDataPaths(mediaRoot);

  return async function prepareImage(
    filePath: string,
    uploadDirectory?: string,
    options?: {
      identity?: { hash: string; assetId: string };
      basic?: boolean;
      defer?: (publish: () => Promise<void>) => void;
    },
  ): Promise<ImportedImage> {
    const photoId = randomBytes(6).toString('base64url');
    let metadata: Metadata;
    let fileStat: Awaited<ReturnType<typeof stat>>;
    let hash: string;
    let assetId: string;

    try {
      fileStat = await lstat(filePath);
      if (!fileStat.isFile()) throw new Error('Expected a regular image file');
      ({ hash, assetId } = options?.identity ?? (await hashOriginal(filePath)));
      metadata = await sharp(filePath, { limitInputPixels: 100_000_000 }).metadata();
    } catch (error) {
      // Sharp reports the pixel limit without a dedicated error code.
      if (error instanceof Error && error.message === 'Input image exceeds pixel limit')
        throw new ImagePixelLimitError(`Cannot read image: ${filePath}`, { cause: error });
      throw new ImageInputError(`Cannot read image: ${filePath}`, { cause: error });
    }

    const original = originalMetadata(metadata, fileStat.size);
    const base = await openStill(filePath, metadata).catch((cause: unknown) => {
      throw new ImageInputError(`Cannot decode image: ${filePath}`, { cause });
    });
    async function render(image: Sharp) {
      try {
        return await image.toBuffer({ resolveWithObject: true });
      } catch (error) {
        throw new ImageInputError(`Cannot decode image: ${filePath}`, { cause: error });
      }
    }

    const directory = assetId;
    const thumbnailDir = join(paths.thumbnails, directory);
    await mkdir(thumbnailDir, { recursive: true });
    if (!(await lstat(thumbnailDir)).isDirectory())
      throw new Error('Invalid media cache directory');
    const thumbnails: ImportedImage['thumbnails'] = [];
    const sourceSize = Math.max(metadata.width, metadata.height);
    const tiers = (
      [
        ['sm', 320],
        ['md', 640],
        ['lg', 1280],
        ['xl', 2560],
      ] as const
    )
      .map(([type, size]) => ({ type, size: Math.min(size, sourceSize) }))
      .filter((tier, index, all) => index === 0 || tier.size !== all[index - 1].size);

    const plan = animationPlan(metadata, fileStat.size);
    let animationLimited = plan === 'limited';
    async function savePreview(
      type: string,
      format: 'avif' | 'gif' | 'webp',
      data: Buffer,
      width: number,
      height: number,
    ) {
      const version = createHash('sha256').update(data).digest('hex').slice(0, 16);
      const filename = `${type}-${version}.${format}`;
      const target = join(thumbnailDir, filename);
      const temporary = `${target}.${photoId}.tmp`;
      async function publish() {
        await remember?.(`${directory}/${filename}`, `${directory}/${filename}.${photoId}.tmp`);
        try {
          await writeFile(temporary, data, { flag: 'wx' });
          await rename(temporary, target);
        } finally {
          await rm(temporary, { force: true });
        }
      }
      if (options?.defer) options.defer(publish);
      else await publish();
      thumbnails.push({
        type,
        filePath: `${directory}/${filename}`,
        size: data.length,
        width,
        height,
        format,
      });
    }
    for (const [index, { type, size }] of tiers.entries()) {
      if (options?.basic && index > 0) break;
      const { data, info } = await render(
        base
          .clone()
          .resize({
            width: size,
            height: size,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .avif({
            quality: index === tiers.length - 1 ? 65 : 60,
            effort: 4,
            chromaSubsampling: '4:4:4',
            bitdepth: 8,
          }),
      );
      await savePreview(type, 'avif', data, info.width, info.height);
    }
    if (!options?.basic && plan === 'copy') {
      const data = await readFile(filePath).catch((cause: unknown) => {
        throw new ImageInputError('Cannot read animation', { cause });
      });
      if (data.length !== fileStat.size || createHash('md5').update(data).digest('hex') !== hash)
        throw new ImageInputError('Animation changed during import');
      await savePreview(
        'an',
        metadata.format === 'gif' ? 'gif' : 'webp',
        data,
        metadata.width,
        metadata.height,
      );
    } else if (!options?.basic && plan === 'encode') {
      const { data, info } = await render(
        sharp(filePath, { animated: true, limitInputPixels: 100_000_000 })
          .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 80 }),
      );
      if (data.length > 10 * MiB) animationLimited = true;
      else await savePreview('an', 'webp', data, info.width, info.pageHeight ?? info.height);
    }
    const preview = await render(
      base
        .clone()
        .resize({
          width: 32,
          height: 32,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .flatten({ background: '#ffffff' })
        .ensureAlpha()
        .raw(),
    );
    let extracted: Awaited<ReturnType<typeof extractExif>> | undefined;
    try {
      extracted = await extractExif(metadata, filePath, logger);
    } catch (error) {
      logger.warn(error, `EXIF metadata could not be decoded: ${filePath}`);
    }
    const { capture, ...attributes } = extracted ?? { capture: undefined };
    const modifiedTime = new Date(Math.floor(fileStat.mtimeMs / 1000) * 1000);
    const storedPath =
      uploadDirectory === undefined ? filePath : await storeUpload(filePath, uploadDirectory, hash);
    if (uploadDirectory === undefined) checkIndexedPath(storedPath);
    const currentStat = await stat(filePath);
    if (currentStat.size !== fileStat.size || currentStat.mtimeMs !== fileStat.mtimeMs) {
      throw new Error(`Image changed during import; retry is required: ${filePath}`);
    }
    return {
      photoId,
      assetId,
      previewVersion:
        options?.basic && (plan !== 'still' || tiers.length > 1) ? 0 : PREVIEW_VERSION,
      ...(animationLimited && !options?.basic && { animationLimited: true }),
      hash,
      filePath: storedPath,
      ...original,
      ratio: original.width / original.height,
      blurHash: encode(
        new Uint8ClampedArray(preview.data),
        preview.info.width,
        preview.info.height,
        4,
        3,
      ),
      timelineAt: capture?.shotTime ?? modifiedTime,
      timelineLocal: capture?.local ?? fallbackTimeline(modifiedTime),
      modifiedTime,
      exif: {
        ...attributes,
        shotTime: capture?.shotTime ?? null,
        shotOffsetMinutes: capture?.shotOffsetMinutes ?? null,
        captureTimeSource: capture?.source ?? 'modified',
      },
      thumbnails,
    };
  };
}
