import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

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

type Model = (typeof models)[keyof typeof models];
export { models as faceModelFiles };

function valid(data: Buffer, model: Model) {
  return (
    data.length === model.bytes && createHash('sha256').update(data).digest('hex') === model.sha256
  );
}

async function downloadModel(model: Model) {
  const response = await fetch(`${source}/${model.directory}/${model.name}`, {
    signal: AbortSignal.timeout(300_000),
    redirect: 'error',
  });
  if (!response.ok || !response.body) {
    throw new Error(`Cannot download ${model.name}: HTTP ${response.status}`);
  }
  const data = Buffer.alloc(model.bytes);
  let offset = 0;
  for await (const chunk of response.body) {
    if (offset + chunk.length > data.length) throw new Error(`Oversized model: ${model.name}`);
    data.set(chunk, offset);
    offset += chunk.length;
  }
  if (offset !== data.length || !valid(data, model))
    throw new Error(`Invalid download: ${model.name}`);
  return data;
}

export class OfflineFaceModelError extends Error {}

export async function loadFaceModel(dataRoot: string, key: keyof typeof models, download: boolean) {
  const model = models[key];
  const directory = join(dataRoot, 'models');
  const path = join(directory, model.name);
  const file = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (file?.isFile() && file.size === model.bytes) {
    const data = await readFile(path);
    if (valid(data, model)) return { data };
  }
  if (!download)
    throw new OfflineFaceModelError(`${file ? 'Invalid' : 'Missing'} model: ${model.name}`);

  const data = await downloadModel(model);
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

export async function uninstallFaceModels(dataRoot: string) {
  for (const model of Object.values(models)) {
    await rm(join(dataRoot, 'models', model.name), { force: true });
  }
}
