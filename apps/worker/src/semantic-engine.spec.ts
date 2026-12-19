import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createSemanticEngine,
  installSemanticModel,
  verifySemanticModel,
} from './semantic-engine.ts';
import { createTokenizer } from './semantic-tokenizer.ts';

// Golden token IDs from cn_clip.clip.tokenize (1.6.0).
const cases: [string, number[]][] = [
  ['一只狗的照片', [671, 1372, 4318, 4638, 4212, 4275]],
  ['Girls running，Café! 🐶', [10803, 11620, 8024, 8377, 106, 100]],
  ['FOO\x00bar\u200b飞机，1234', [148, 8902, 11031, 7607, 3322, 8024, 10343]],
  ['a 𠀀猫\t好！', [143, 100, 4344, 1962, 8013]],
  ['a'.repeat(201), [100]],
  ['猫'.repeat(55), Array(50).fill(4344)],
];

function checkTokens(vocab: string) {
  const tokenize = createTokenizer(vocab);
  for (const [query, ids] of cases) {
    const expected = new BigInt64Array(52);
    expected.set([101n, ...ids.map(BigInt), 102n]);
    expect(tokenize(query)).toEqual(expected);
  }
}

it('matches Chinese CLIP tokenization, including WordPiece, accents and truncation', () => {
  const vocab: string[] = [];
  const tokens = [
    '一 只 狗 的 照 片',
    'girls running ， cafe ! [UNK]',
    'f ##oo ##bar 飞 机 ， 1234',
    'a [UNK] 猫 好 ！',
  ];
  tokens.forEach((words, i) =>
    words.split(' ').forEach((word, j) => {
      vocab[cases[i][1][j]] = word;
    }),
  );
  const subset = vocab.join('\n');
  checkTokens(subset);
  expect(createTokenizer(subset)('girls🐶').slice(0, 4)).toEqual(
    BigInt64Array.of(101n, 100n, 102n, 0n),
  );
});

describe('offline RN50', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(process.cwd(), '.rn50-'));
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(root, { recursive: true, force: true });
  });

  it('rejects unexpected release redirects and removes corrupt staged files', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.redirect('https://other.example/vocab.txt', 302))
      .mockResolvedValueOnce(
        Response.redirect('https://release-assets.githubusercontent.com/vocab', 302),
      )
      .mockResolvedValueOnce(new Response(new Uint8Array(109540)));
    vi.stubGlobal('fetch', fetch);
    const install = () => installSemanticModel(root, async () => {});
    await expect(install()).rejects.toThrow('unexpected redirect');
    expect(fetch).toHaveBeenCalledTimes(1);
    await expect(install()).rejects.toThrow('Invalid RN50 download');
    expect(await readdir(join(root, 'chinese-clip-rn50'))).toEqual([]);
  });

  it('rejects missing weights and same-size corrupt vocabulary before inference', async () => {
    const folder = join(root, 'chinese-clip-rn50');
    await mkdir(folder);
    await writeFile(join(folder, 'vocab.txt'), Buffer.alloc(109540));
    await expect(verifySemanticModel(root)).rejects.toThrow('Invalid semantic model: vocab.txt');
    await expect(createSemanticEngine(root, 'text')).rejects.toThrow(
      'Invalid semantic model: vocab.txt',
    );
    await expect(createSemanticEngine(root, 'image')).rejects.toThrow(
      'Missing semantic model: image.onnx',
    );
  });

  const models = process.env.RN50_MODELS;
  it.runIf(models)(
    'encodes a synthetic AVIF and ranks its color using separate CPU sessions',
    async () => {
      await verifySemanticModel(models!);
      checkTokens(await readFile(join(models!, 'chinese-clip-rn50', 'vocab.txt'), 'utf8'));
      const path = join(root, 'red.avif');
      await sharp({ create: { width: 320, height: 180, channels: 3, background: '#ff0000' } })
        .avif()
        .toFile(path);
      const vision = await createSemanticEngine(models!, 'image');
      let packed: Uint8Array;
      try {
        await expect(vision.text('猫')).rejects.toThrow('text encoder not loaded');
        packed = await vision.image(path);
      } finally {
        await vision.release();
      }
      expect(packed.byteLength).toBe(1028);
      const scale = new DataView(packed.buffer, packed.byteOffset).getFloat32(0, true);
      const vector = new Int8Array(packed.buffer, packed.byteOffset + 4, 1024);
      expect(Math.hypot(...vector) * scale).toBeCloseTo(1, 2);
      const language = await createSemanticEngine(models!, 'text');
      try {
        await expect(language.image(path)).rejects.toThrow('image encoder not loaded');
        async function score(query: string) {
          const text = await language.text(query);
          expect(text).toHaveLength(1024);
          expect(Math.hypot(...text)).toBeCloseTo(1, 6);
          return text.reduce((total, value, i) => total + value * vector[i] * scale, 0);
        }
        expect(await score('红色')).toBeGreaterThan(await score('蓝色'));
      } finally {
        await language.release();
      }
    },
    30000,
  );
});
