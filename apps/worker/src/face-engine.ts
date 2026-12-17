import type { InferenceSession } from 'onnxruntime-node';
import sharp, { type Sharp } from 'sharp';

import { loadFaceModels, type FaceProfile } from './face-engine-models.ts';

export { uninstallFaceModels } from './face-engine-models.ts';

export interface DetectedFace {
  x: number;
  y: number;
  width: number;
  height: number;
  landmarks: number[];
  quality: number;
  vector: Float32Array;
}

type Box = Omit<DetectedFace, 'vector'>;
const side = 640;
const crop = 112;
const clamp = (value: number) => Math.max(0, Math.min(1, value));

function overlap(a: Box, b: Box) {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  const intersection = Math.max(0, width) * Math.max(0, height);
  return intersection / (a.width * a.height + b.width * b.height - intersection);
}

// OpenCV FaceDetectorYN: three anchor-free grids, with offsets in stride units.
function decode(outputs: InferenceSession.ReturnType, width: number, height: number) {
  const candidates: Box[] = [];
  for (const stride of [8, 16, 32]) {
    const grid = side / stride;
    const cls = outputs[`cls_${stride}`].data as Float32Array;
    const obj = outputs[`obj_${stride}`].data as Float32Array;
    const boxes = outputs[`bbox_${stride}`].data as Float32Array;
    const points = outputs[`kps_${stride}`].data as Float32Array;
    for (let i = 0; i < grid * grid; i++) {
      const quality = Math.sqrt(clamp(cls[i]) * clamp(obj[i]));
      if (quality < 0.8) continue;
      const col = i % grid;
      const row = Math.floor(i / grid);
      const cx = ((col + boxes[4 * i]) * stride) / width;
      const cy = ((row + boxes[4 * i + 1]) * stride) / height;
      const halfW = (Math.exp(boxes[4 * i + 2]) * stride) / (2 * width);
      const halfH = (Math.exp(boxes[4 * i + 3]) * stride) / (2 * height);
      const x = clamp(cx - halfW);
      const y = clamp(cy - halfH);
      const w = clamp(cx + halfW) - x;
      const h = clamp(cy + halfH) - y;
      if (w <= 0 || h <= 0) continue;
      const landmarks = [];
      for (let k = 10 * i; k < 10 * i + 10; k += 2) {
        landmarks.push(clamp(((col + points[k]) * stride) / width));
        landmarks.push(clamp(((row + points[k + 1]) * stride) / height));
      }
      candidates.push({ x, y, width: w, height: h, landmarks, quality });
    }
  }

  return suppress(candidates, 0.3);
}

function suppress(candidates: Box[], threshold: number) {
  const kept: Box[] = [];
  for (const face of candidates.sort((a, b) => b.quality - a.quality)) {
    if (!kept.some((other) => overlap(face, other) > threshold)) kept.push(face);
  }
  return kept;
}

// SCRFD uses two anchors at each grid point. Outputs are grouped by score, box and landmarks.
export function decodeScrfd(outputs: readonly Float32Array[], width: number, height: number) {
  const candidates: Box[] = [];
  for (const [level, stride] of [8, 16, 32].entries()) {
    const grid = side / stride;
    const scores = outputs[level];
    const boxes = outputs[level + 3];
    const points = outputs[level + 6];
    if (
      scores.length !== grid * grid * 2 ||
      boxes.length !== scores.length * 4 ||
      points.length !== scores.length * 10
    )
      throw new Error('Invalid SCRFD output shape');
    for (let i = 0; i < scores.length; i++) {
      const quality = scores[i];
      if (quality < 0.5) continue;
      const cell = Math.floor(i / 2);
      const col = cell % grid;
      const row = Math.floor(cell / grid);
      const x = clamp(((col - boxes[4 * i]) * stride) / width);
      const y = clamp(((row - boxes[4 * i + 1]) * stride) / height);
      const w = clamp(((col + boxes[4 * i + 2]) * stride) / width) - x;
      const h = clamp(((row + boxes[4 * i + 3]) * stride) / height) - y;
      if (w <= 0 || h <= 0) continue;
      const landmarks = [];
      for (let k = 10 * i; k < 10 * i + 10; k += 2) {
        landmarks.push(
          clamp(((col + points[k]) * stride) / width),
          clamp(((row + points[k + 1]) * stride) / height),
        );
      }
      candidates.push({ x, y, width: w, height: h, landmarks, quality });
    }
  }
  return suppress(candidates, 0.4);
}

// Both recognizers use the same five-point template. Fit a similarity transform
// from original pixels to target, then sample its inverse at each output pixel.
const template = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];

function align(rgb: Buffer, width: number, height: number, landmarks: number[]) {
  const points = template.map((_, i) => [landmarks[2 * i] * width, landmarks[2 * i + 1] * height]);
  const mx = points.reduce((sum, [x]) => sum + x, 0) / points.length;
  const my = points.reduce((sum, [, y]) => sum + y, 0) / points.length;
  const tx = 56.0262;
  const ty = 71.9008;
  let dot = 0;
  let cross = 0;
  let variance = 0;
  for (const [i, point] of points.entries()) {
    const x = point[0] - mx;
    const y = point[1] - my;
    const u = template[i][0] - tx;
    const v = template[i][1] - ty;
    dot += x * u + y * v;
    cross += x * v - y * u;
    variance += x * x + y * y;
  }
  const scale = variance / (dot * dot + cross * cross);
  if (!Number.isFinite(scale)) throw new Error('Invalid face landmarks');
  const a = dot * scale;
  const b = cross * scale;
  const input = new Float32Array(3 * crop * crop);
  const pixel = (x: number, y: number, c: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? 0 : rgb[3 * (y * width + x) + c];
  for (let v = 0; v < crop; v++) {
    for (let u = 0; u < crop; u++) {
      const sx = mx + a * (u - tx) + b * (v - ty);
      const sy = my - b * (u - tx) + a * (v - ty);
      const x = Math.floor(sx);
      const y = Math.floor(sy);
      const dx = sx - x;
      const dy = sy - y;
      for (let c = 0; c < 3; c++) {
        const top = pixel(x, y, c) * (1 - dx) + pixel(x + 1, y, c) * dx;
        const bottom = pixel(x, y + 1, c) * (1 - dx) + pixel(x + 1, y + 1, c) * dx;
        input[c * crop * crop + v * crop + u] = Math.round(top * (1 - dy) + bottom * dy);
      }
    }
  }
  return input;
}

export async function openFaceEngine(dataRoot: string, model: FaceProfile, download: boolean) {
  const { detection, recognition } = await loadFaceModels(dataRoot, model, download);
  const buffalo = model === 'buffalo_m';
  // The native runtime reads this once at initialization, before any sessions exist.
  process.env['ORT_DISABLE_TELEMETRY'] = '1';
  const ort = await import('onnxruntime-node');
  const options: InferenceSession.SessionOptions = {
    executionProviders: ['cpu'],
    intraOpNumThreads: 1,
    interOpNumThreads: 1,
    logSeverityLevel: 3,
  };
  const detector = await ort.InferenceSession.create(detection.data, options);
  const sessions = [detector];
  async function close() {
    await Promise.all(sessions.splice(0).map((session) => session.release()));
  }
  try {
    const recognizer = await ort.InferenceSession.create(recognition.data, options);
    sessions.push(recognizer);
    async function locate(data: Float32Array, width: number, height: number) {
      const outputs = await detector.run({
        [detector.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, side, side]),
      });
      return buffalo
        ? decodeScrfd(
            detector.outputNames.map((name) => outputs[name].data as Float32Array),
            width,
            height,
          )
        : decode(outputs, width, height);
    }
    async function embed(data: Float32Array) {
      if (buffalo) for (let i = 0; i < data.length; i++) data[i] = (data[i] - 127.5) / 127.5;
      const output = await recognizer.run({
        [recognizer.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, crop, crop]),
      });
      const values = output[recognizer.outputNames[0]].data as Float32Array;
      const norm = Math.hypot(...values);
      if (values.length !== (buffalo ? 512 : 128) || !Number.isFinite(norm) || norm === 0) {
        throw new Error(`Invalid ${model} embedding`);
      }
      return values.map((value) => value / norm);
    }

    await locate(new Float32Array(3 * side * side), side, side);
    await embed(new Float32Array(3 * crop * crop));
    await detection.install?.();
    await recognition.install?.();

    async function findBoxes(photo: Sharp) {
      const { data, info } = await photo
        .resize(side, side, { fit: 'inside' })
        .raw()
        .toBuffer({ resolveWithObject: true });
      // Pad in pixel space: YuNet expects BGR, SCRFD normalized RGB.
      const input = new Float32Array(3 * side * side);
      if (buffalo) input.fill(-127.5 / 128);
      for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
          const source = (y * info.width + x) * 3;
          const index = y * side + x;
          for (let channel = 0; channel < 3; channel++) {
            input[index + channel * side * side] = buffalo
              ? (data[source + channel] - 127.5) / 128
              : data[source + 2 - channel];
          }
        }
      }
      return locate(input, info.width, info.height);
    }

    async function detect(filePath: string, existing?: Box[]): Promise<DetectedFace[]> {
      if (existing?.length === 0) return [];
      const photo = sharp(filePath, { limitInputPixels: 100_000_000 })
        .autoOrient()
        .toColourspace('srgb')
        .removeAlpha();
      const boxes = existing ?? (await findBoxes(photo.clone()));
      if (!boxes.length) return [];
      const original = await photo.raw().toBuffer({ resolveWithObject: true });
      const faces: DetectedFace[] = [];
      for (const box of boxes) {
        const aligned = align(
          original.data,
          original.info.width,
          original.info.height,
          box.landmarks,
        );
        faces.push({ ...box, vector: await embed(aligned) });
      }
      return faces;
    }
    return { detect, close };
  } catch (error) {
    await close();
    throw error;
  }
}
