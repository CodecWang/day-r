import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Unzip, UnzipInflate } from 'fflate';

// Sizes and hashes from the Git LFS pointers at this OpenCV Zoo revision.
const source =
  'https://media.githubusercontent.com/media/opencv/opencv_zoo/48b10fa505aeb51fbd127fc60a5c660040e823b7/models';
const models = {
  detector: {
    directory: 'face_detection_yunet',
    name: 'face_detection_yunet_2023mar.onnx',
    bytes: 232589,
    sha256: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
  },
  standard: {
    directory: 'face_recognition_sface',
    name: 'face_recognition_sface_2021dec.onnx',
    bytes: 38696353,
    sha256: '0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79',
  },
  light: {
    directory: 'face_recognition_sface',
    name: 'face_recognition_sface_2021dec_int8.onnx',
    bytes: 9896933,
    sha256: '2b0e941e6f16cc048c20aee0c8e31f569118f65d702914540f7bfdc14048d78a',
  },
};

const buffaloArchive = {
  name: 'buffalo_m.zip',
  bytes: 275951529,
  sha256: 'd98264bd8f2dc75cbc2ddce2a14e636e02bb857b3051c234b737bf3b614edca9',
};
const buffaloDetector = {
  name: 'det_2.5g.onnx',
  bytes: 3292009,
  sha256: '041f73f47371333d1d17a6fee6c8ab4e6aecabefe398ff32cca4e2d5eaee0af9',
};
const buffaloRecognizer = {
  name: 'w600k_r50.onnx',
  bytes: 174383860,
  sha256: '4c06341c33c2ca1f86781dab0e829f88ad5b64be9fba56e56bc9ebdefc619e43',
};
type Model = { name: string; bytes: number; sha256: string };
export type FaceProfile = 'standard' | 'light' | 'buffalo_m';

function valid(data: Uint8Array, model: Model) {
  return (
    data.length === model.bytes && createHash('sha256').update(data).digest('hex') === model.sha256
  );
}

async function downloadModel(model: Model, url: string, consume: (chunk: Uint8Array) => void) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(300_000),
    redirect: model === buffaloArchive ? 'follow' : 'error',
  });
  if (!response.ok || !response.body) {
    throw new Error(`Cannot download ${model.name}: HTTP ${response.status}`);
  }
  const hash = createHash('sha256');
  let offset = 0;
  for await (const chunk of response.body) {
    if (offset + chunk.length > model.bytes) throw new Error(`Oversized model: ${model.name}`);
    hash.update(chunk);
    consume(chunk);
    offset += chunk.length;
  }
  if (offset !== model.bytes || hash.digest('hex') !== model.sha256)
    throw new Error(`Invalid download: ${model.name}`);
}

async function downloadBuffalo() {
  const files = new Map<string, Uint8Array>();
  const zip = new Unzip((entry) => {
    const model = [buffaloDetector, buffaloRecognizer].find(
      (m) => entry.name === `buffalo_m/${m.name}`,
    );
    if (!model) return;
    if (files.has(model.name)) throw new Error(`Duplicate entry: ${entry.name}`);
    const data = new Uint8Array(model.bytes);
    let offset = 0;
    entry.ondata = (error, chunk, final) => {
      if (error) throw error;
      if (offset + chunk.length > model.bytes) throw new Error(`Oversized model: ${model.name}`);
      data.set(chunk, offset);
      offset += chunk.length;
      if (final) {
        if (offset !== model.bytes || !valid(data, model))
          throw new Error(`Invalid model: ${model.name}`);
        files.set(model.name, data);
      }
    };
    entry.start();
  });
  zip.register(UnzipInflate);
  await downloadModel(
    buffaloArchive,
    'https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_m.zip',
    (chunk) => zip.push(chunk),
  );
  zip.push(new Uint8Array(), true);
  if (files.size !== 2) throw new Error('Incomplete Buffalo_M archive');
  return files;
}

async function loadModel(dataRoot: string, model: Model, fetchData?: () => Promise<Uint8Array>) {
  const directory = join(dataRoot, 'models');
  const path = join(directory, model.name);
  const file = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (file?.isFile() && file.size === model.bytes) {
    const data = await readFile(path);
    if (valid(data, model)) return { data };
  }
  if (!fetchData) throw new Error(`${file ? 'Invalid' : 'Missing'} model: ${model.name}`);

  const data = await fetchData();
  return {
    data,
    async install() {
      await mkdir(directory, { recursive: true });
      const staging = `${path}.${randomUUID()}.part`;
      try {
        await writeFile(staging, data, { flag: 'wx' });
        await rename(staging, path);
      } finally {
        await rm(staging, { force: true });
      }
    },
  };
}

export async function loadFaceModels(dataRoot: string, profile: FaceProfile, download: boolean) {
  if (profile !== 'buffalo_m') {
    const load = (model: (typeof models)[keyof typeof models]) =>
      loadModel(
        dataRoot,
        model,
        download
          ? async () => {
              const data = Buffer.alloc(model.bytes);
              let offset = 0;
              await downloadModel(model, `${source}/${model.directory}/${model.name}`, (chunk) => {
                data.set(chunk, offset);
                offset += chunk.length;
              });
              return data;
            }
          : undefined,
      );
    return { detection: await load(models.detector), recognition: await load(models[profile]) };
  }
  let files: Map<string, Uint8Array> | undefined;
  async function extract(model: Model) {
    files ??= await downloadBuffalo();
    const data = files.get(model.name);
    if (!data) throw new Error(`Missing archive entry: ${model.name}`);
    return data;
  }
  const load = (model: Model) =>
    loadModel(dataRoot, model, download ? () => extract(model) : undefined);
  return { detection: await load(buffaloDetector), recognition: await load(buffaloRecognizer) };
}

export async function uninstallFaceModels(dataRoot: string) {
  for (const model of [...Object.values(models), buffaloDetector, buffaloRecognizer]) {
    await rm(join(dataRoot, 'models', model.name), { force: true });
  }
}
