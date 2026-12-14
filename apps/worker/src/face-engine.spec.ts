import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openFaceEngine, uninstallFaceModels } from './face-engine.ts';

describe('face model installation', () => {
  let root: string;
  let models: string;
  const detector = 'face_detection_yunet_2023mar.onnx';

  beforeEach(async () => {
    root = await mkdtemp(join(process.cwd(), '.face-engine-'));
    models = join(root, 'models');
    await mkdir(models);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(root, { recursive: true, force: true });
  });

  it('rejects missing and same-size corrupted offline weights without contacting the source', async () => {
    const request = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', request);
    await expect(openFaceEngine(root, 'standard', false)).rejects.toThrow('Missing model');
    await writeFile(join(models, detector), Buffer.alloc(232589));
    await expect(openFaceEngine(root, 'light', false)).rejects.toThrow('Invalid model');
    expect(request).not.toHaveBeenCalled();
  });

  it('does not publish a truncated download or remove unrelated models', async () => {
    const file = join(models, detector);
    await writeFile(file, 'old');
    await writeFile(join(models, 'other.onnx'), '');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('truncated')));
    await expect(openFaceEngine(root, 'light', true)).rejects.toThrow('Invalid download');
    expect(await readFile(file, 'utf8')).toBe('old');
    await uninstallFaceModels(root);
    expect(await readdir(models)).toEqual(['other.onnx']);
  });

  // Opt in with a local models directory and an authorized single-face image.
  const dataRoot = process.env['FACE_TEST_ROOT'];
  const sample = process.env['FACE_TEST_SAMPLE'];
  it.skipIf(!dataRoot || !sample)(
    'uses identical detection and reuses saved landmarks in order',
    async () => {
      const blank = join(root, 'blank.png');
      await sharp({ create: { width: 400, height: 300, channels: 3, background: 'white' } })
        .png()
        .toFile(blank);
      const standard = await openFaceEngine(dataRoot!, 'standard', false);
      const [face] = await standard.detect(sample!).finally(standard.close);
      const { vector, ...box } = face;
      expect(Math.hypot(...vector)).toBeCloseTo(1);
      const light = await openFaceEngine(dataRoot!, 'light', false);
      try {
        expect(await light.detect(blank)).toEqual([]);
        const [detected] = await light.detect(sample!);
        expect(detected).toMatchObject(box);
        expect(Math.hypot(...detected.vector)).toBeCloseTo(1);
        expect(await light.detect(sample!, [])).toEqual([]);
        const reused = await light.detect(sample!, [{ ...box, quality: 0.1 }, box]);
        expect(reused).toEqual([{ ...detected, quality: 0.1 }, detected]);
      } finally {
        await light.close();
      }
    },
    30000,
  );
});
