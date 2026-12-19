import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { lstat, mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

import type { InferenceSession, Tensor } from 'onnxruntime-node';
import sharp from 'sharp';

import {
  fetchReleaseAsset,
  checkedSemanticFile,
  semanticFiles,
  InvalidSemanticModel,
} from '@day-r/queue';

import { createTokenizer } from './semantic-tokenizer.ts';

export { verifySemanticModel } from '@day-r/queue';
const source = 'https://github.com/CodecWang/day-r/releases/download/model-rn50-v1';

export async function installSemanticModel(
  directory: string,
  progress: (bytes: number) => Promise<void>,
) {
  const target = join(directory, 'chinese-clip-rn50');
  await mkdir(target, { recursive: true });
  if (!(await lstat(target)).isDirectory()) throw new Error('Invalid semantic model directory');
  let completed = 0;
  for (const name of Object.keys(semanticFiles) as (keyof typeof semanticFiles)[]) {
    const [size, digest] = semanticFiles[name];
    try {
      await checkedSemanticFile(directory, name, false);
    } catch (error) {
      if (!(error instanceof InvalidSemanticModel)) throw error;
      const path = join(target, name);
      const staging = `${path}.${randomUUID()}.part`;
      const response = await fetchReleaseAsset(`${source}/${name}`, AbortSignal.timeout(600_000));
      if (!response?.ok || !response.body) {
        await response?.body?.cancel();
        throw new Error(
          `RN50 download failed: ${name} (${response?.status ?? 'unexpected redirect'})`,
        );
      }
      const hash = createHash('sha256');
      let received = 0;
      let lastUpdate = 0;
      try {
        await pipeline(
          response.body,
          async function* (chunks) {
            for await (const chunk of chunks) {
              received += chunk.byteLength;
              if (received > size) throw new Error(`Oversized RN50 file: ${name}`);
              hash.update(chunk);
              if (received < size && Date.now() - lastUpdate >= 1000) {
                await progress(completed + received);
                lastUpdate = Date.now();
              }
              yield chunk;
            }
          },
          createWriteStream(staging, { flags: 'wx' }),
        );
        if (received !== size || hash.digest('hex') !== digest)
          throw new Error(`Invalid RN50 download: ${name}`);
        await rename(staging, path);
      } finally {
        await rm(staging, { force: true });
      }
    }
    completed += size;
    await progress(completed);
  }
}

async function pixels(path: string) {
  const rgb = await sharp(path)
    .autoOrient()
    .resize(224, 224, { fit: 'fill', kernel: 'cubic' })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer();
  const mean = [0.48145466, 0.4578275, 0.40821073];
  const std = [0.26862954, 0.26130258, 0.27577711];
  const plane = 224 * 224;
  const data = new Float32Array(3 * plane);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < plane; i++) {
      data[c * plane + i] = (rgb[i * 3 + c] / 255 - mean[c]) / std[c];
    }
  }
  return data;
}

async function encode(session: InferenceSession, input: Tensor) {
  const { embedding } = await session.run({ input });
  const data = embedding.data;
  if (!(data instanceof Float32Array) || data.length !== 1024) {
    throw new Error('Unexpected semantic embedding shape');
  }
  const norm = Math.hypot(...data);
  if (!Number.isFinite(norm) || norm === 0) throw new Error('Invalid semantic embedding');
  return data.map((x) => x / norm);
}

function pack(vector: Float32Array) {
  const scale = Math.fround(Math.max(...vector.map(Math.abs)) / 127);
  const buffer = new ArrayBuffer(4 + vector.length);
  new DataView(buffer).setFloat32(0, scale, true);
  const values = new Int8Array(buffer, 4);
  for (let i = 0; i < vector.length; i++) values[i] = Math.round(vector[i] / scale);
  return new Uint8Array(buffer);
}

export async function createSemanticEngine(directory: string, side?: 'image' | 'text') {
  const vocab =
    side === 'image' ? undefined : await checkedSemanticFile(directory, 'vocab.txt', true);
  const tokenize = vocab && createTokenizer(vocab.toString('utf8'));
  process.env.ORT_DISABLE_TELEMETRY = '1';
  const ort = await import('onnxruntime-node');
  async function load(name: 'image.onnx' | 'text.onnx') {
    const bytes = await checkedSemanticFile(directory, name, true);
    return ort.InferenceSession.create(bytes, {
      executionProviders: ['cpu'],
      intraOpNumThreads: 1,
      interOpNumThreads: 1,
    });
  }
  const vision = side === 'text' ? undefined : await load('image.onnx');
  const language =
    side === 'image'
      ? undefined
      : await load('text.onnx').catch(async (error) => {
          await vision?.release();
          throw error;
        });
  return {
    async image(previewPath: string) {
      if (!vision) throw new Error('Semantic image encoder not loaded');
      const input = new ort.Tensor('float32', await pixels(previewPath), [1, 3, 224, 224]);
      return pack(await encode(vision, input));
    },
    async text(query: string) {
      if (!language || !tokenize) throw new Error('Semantic text encoder not loaded');
      return encode(language, new ort.Tensor('int64', tokenize(query), [1, 52]));
    },
    async release() {
      await Promise.all([vision?.release(), language?.release()]);
    },
  };
}
