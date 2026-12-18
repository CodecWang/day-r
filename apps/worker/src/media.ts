import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import sharp, { type Metadata } from 'sharp';

import { TaskFailure } from './task-error.ts';

const run = promisify(execFile);
const timeout = 30_000;
const maxPixels = 100_000_000;
const ffmpeg = () => process.env['FFMPEG_PATH'] || 'ffmpeg';

export async function checkMediaTools(logger: { warn(error: unknown, message: string): void }) {
  const tools = [
    { name: 'FFmpeg', path: ffmpeg() },
    { name: 'FFprobe', path: process.env['FFPROBE_PATH'] || 'ffprobe' },
  ];
  for (const tool of tools) {
    try {
      const { stdout } = await run(tool.path, ['-version'], { timeout: 5000 });
      if (!stdout.toLowerCase().startsWith(`${tool.name.toLowerCase()} version `))
        throw new Error(`Unexpected ${tool.name} executable`);
      if (tool.name === 'FFmpeg') {
        const { stdout: decoders } = await run(tool.path, ['-hide_banner', '-decoders'], {
          timeout: 5000,
        });
        if (!/^\s*V\S*\s+hevc\s/m.test(decoders)) throw new Error('Missing HEVC decoder');
      }
      console.log(stdout.split('\n')[0]);
    } catch (error) {
      logger.warn(
        error,
        `${tool.name} capability check failed; continuing with available image formats`,
      );
    }
  }
}

export async function openStill(filePath: string, metadata?: Metadata) {
  const input = sharp(filePath, { limitInputPixels: maxPixels });
  const info = metadata ?? (await input.metadata());
  if (info.format !== 'heif' || info.compression !== 'hevc') return input.autoOrient();

  const { width, height } = info.autoOrient;
  if (width * height > maxPixels) throw new Error('HEIC exceeds the image pixel limit');
  const bytes = width * height * 4;
  // PAM includes the decoded dimensions. A HEVC stream may be only one tile.
  const { stdout } = await run(
    ffmpeg(),
    [
      '-nostdin',
      '-v',
      'error',
      '-protocol_whitelist',
      'file',
      '-f',
      'mov',
      '-i',
      filePath,
      '-frames:v',
      '1',
      '-pix_fmt',
      'rgba',
      '-c:v',
      'pam',
      '-f',
      'image2pipe',
      'pipe:1',
    ],
    { encoding: 'buffer', timeout, killSignal: 'SIGKILL', maxBuffer: bytes + 256 },
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'EACCES')
      throw new TaskFailure('heicDecoder', 'FFmpeg is unavailable', { cause: error });
    throw new TaskFailure('heicDecoder', 'HEIC decode failed', { cause: error });
  });
  const header = `P7\nWIDTH ${width}\nHEIGHT ${height}\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n`;
  if (
    stdout.length !== bytes + header.length ||
    stdout.toString('ascii', 0, header.length) !== header
  )
    throw new TaskFailure('heicDecoder', 'FFmpeg did not return the complete oriented HEIC image');
  return sharp(stdout.subarray(header.length), { raw: { width, height, channels: 4 } });
}
