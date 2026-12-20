import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import sharp, { type Metadata } from 'sharp';

import { TaskFailure } from './task-error.ts';

const run = promisify(execFile);
const timeout = 30_000;
const maxPixels = 100_000_000;
const decoder = () => process.env['DAYR_HEIC_PATH'] || 'dayr-heic';

export async function checkMediaTools(logger: { warn(error: unknown, message: string): void }) {
  try {
    const { stdout } = await run(decoder(), ['--check'], { timeout: 5000 });
    console.log(stdout.trim());
  } catch (error) {
    logger.warn(error, 'HEIC decoder unavailable; continuing with other image formats');
  }
}

export async function openStill(filePath: string, metadata?: Metadata) {
  const input = sharp(filePath, { limitInputPixels: maxPixels });
  const info = metadata ?? (await input.metadata());
  if (info.format !== 'heif' || info.compression !== 'hevc') return input.autoOrient();

  const { width, height } = info.autoOrient;
  if (width * height > maxPixels)
    throw new TaskFailure('heicDecoder', 'HEIC exceeds the image pixel limit');
  const bytes = width * height * 4;
  const { stdout } = await run(decoder(), [filePath, `${width}x${height}`], {
    encoding: 'buffer',
    timeout,
    killSignal: 'SIGKILL',
    maxBuffer: Math.max(bytes, 4096),
  }).catch((cause: unknown) => {
    throw new TaskFailure('heicDecoder', 'HEIC decode failed', { cause });
  });
  if (stdout.length !== bytes) throw new TaskFailure('heicDecoder', 'Incomplete HEIC pixel buffer');
  return sharp(stdout, { raw: { width, height, channels: 4 } });
}
