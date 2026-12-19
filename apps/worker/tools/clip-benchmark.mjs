import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import sharp from 'sharp';

process.env.ORT_DISABLE_TELEMETRY = '1';
const ort = await import('onnxruntime-node');
const [, , folder, model, threads = '1'] = process.argv;
assert(['rn', 'vit', 'int8', 'sig'].includes(model) && ['1', '2'].includes(threads));
const sig = model === 'sig';
const files = readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.jpe?g$/i.test(entry.name))
  .map((entry) => join(entry.parentPath, entry.name))
  .sort();
const labels = JSON.parse(readFileSync('labels.json', 'utf8'));
const tokens = JSON.parse(readFileSync(sig ? 'sig.json' : 'cn.json', 'utf8'));
assert(tokens.length === labels.length * 4 + 4);
for (const group of labels) {
  assert(group.length && new Set(group).size === group.length);
  for (const id of group) assert(Number.isInteger(id) && id >= 0 && id < files.length);
}

const mean = sig ? [0.5, 0.5, 0.5] : [0.48145466, 0.4578275, 0.40821073];
const std = sig ? mean : [0.26862954, 0.26130258, 0.27577711];
async function pixels(source) {
  const rgb = await sharp(source)
    .autoOrient()
    .resize(224, 224, { fit: 'fill', kernel: sig ? 'linear' : 'cubic' })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer();
  const data = new Float32Array(3 * 224 * 224);
  assert.equal(rgb.length, data.length);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < 224 * 224; i++) {
      data[c * 224 * 224 + i] = (rgb[i * 3 + c] / 255 - mean[c]) / std[c];
    }
  }
  return new ort.Tensor('float32', data, [1, 3, 224, 224]);
}

async function load(side) {
  const path = sig ? `${side === 'image' ? 'vision' : side}_model.onnx` : `${model}-${side}.onnx`;
  const start = performance.now();
  const session = await ort.InferenceSession.create(path, {
    intraOpNumThreads: Number(threads),
    interOpNumThreads: 1,
    executionProviders: ['cpu'],
  });
  console.log(side, 'load ms', Math.round(performance.now() - start));
  return session;
}

async function encode(session, tensor) {
  const key = sig ? 'pooler_output' : session.outputNames[0];
  const output = await session.run({ [session.inputNames[0]]: tensor }, [key]);
  const data = output[key].data;
  const norm = Math.hypot(...data);
  assert(Number.isFinite(norm) && norm > 0);
  return data.map((x) => x / norm);
}

function dot(a, b, offset = 0) {
  let sum = 0;
  for (let j = 0; j < a.length; j++) sum += a[j] * b[offset + j];
  return sum;
}

function meanOf(values) {
  return +(values.reduce((a, b) => a + b, 0) / values.length).toFixed(4);
}

function p95(values) {
  return +values.toSorted((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1].toFixed(2);
}

function evaluate(images, queries) {
  const ranked = queries.map((query) =>
    images.map((v, id) => ({ id, score: dot(query, v) })).sort((a, b) => b.score - a.score),
  );
  const metrics = ranked.slice(0, -4).map((rows, i) => {
    const gold = labels[Math.floor(i / 4)];
    const hits = rows.map(({ id }) => Number(gold.includes(id)));
    const dcg = (items) => items.slice(0, 20).reduce((s, x, j) => s + x / Math.log2(j + 2), 0);
    return [
      hits.slice(0, 10).reduce((a, b) => a + b) / 10,
      hits.slice(0, 50).reduce((a, b) => a + b) / gold.length,
      dcg(hits) / dcg(gold.map(() => 1)),
      hits[0],
    ];
  });
  for (const english of [false, true]) {
    const rows = metrics.filter((_, i) => (i % 4 === 3) === english);
    console.log(
      english ? 'en' : 'zh',
      'P10 R50 nDCG20 hit1',
      rows[0].map((_, j) => meanOf(rows.map((r) => r[j]))),
    );
  }
  console.log(
    'second group hits@10',
    metrics.slice(4, 7).map((m) => m[0] * 10),
    'negative top1',
    ranked.slice(-4).map((r) => +r[0].score.toFixed(3)),
    'min positive top1',
    Math.min(...ranked.slice(0, -4).map((r) => +r[0].score.toFixed(3))),
  );
}

const text = await load('text');
const queries = [];
const times = [];
for (const ids of tokens) {
  const start = performance.now();
  queries.push(
    await encode(text, new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length])),
  );
  times.push(performance.now() - start);
}
console.log(
  model,
  threads,
  files.length,
  'dimensions',
  queries[0].length,
  'text p95 ms',
  p95(times.slice(1)),
);
console.log('text RSS MiB', Math.round(process.memoryUsage.rss() / 2 ** 20));
scan(queries, process.argv.includes('--byte-index'));
await text.release();

const image = await load('image');
await encode(image, await pixels(files[0]));
for (const size of [0, 320, 640]) {
  const images = [];
  const elapsed = [];
  for (const file of files) {
    const source = size
      ? await sharp(file)
          .autoOrient()
          .resize(size, size, { fit: 'inside', withoutEnlargement: true })
          .avif({ quality: 60, effort: 4, chromaSubsampling: '4:4:4', bitdepth: 8 })
          .toBuffer()
      : file;
    const start = performance.now();
    const vector = await encode(image, await pixels(source));
    assert.equal(vector.length, queries[0].length);
    images.push(vector);
    elapsed.push(performance.now() - start);
  }
  console.log(size || 'original', 'image mean/p95 ms', meanOf(elapsed), p95(elapsed));
  evaluate(images, queries);
  if (size === 320 && model === 'rn') {
    console.log('320: signed byte storage, per-vector scale');
    evaluate(
      images.map((v) => {
        const { bytes, step } = pack(v);
        return Float32Array.from(bytes, (x) => x * step);
      }),
      queries,
    );
  }
}
await image.release();
console.log('whole process peak MiB', Math.round(process.resourceUsage().maxRSS / 1024));

function pack(vector) {
  const step = Math.fround(Math.max(...vector.map(Math.abs)) / 127);
  return { bytes: Int8Array.from(vector, (x) => Math.round(x / step)), step };
}

// Repeat real vectors to measure memory bandwidth, not retrieval quality.
function scan(queries, packed) {
  const dim = queries[0].length;
  const matrix = packed ? new Int8Array(100000 * dim) : new Float32Array(100000 * dim);
  const rows = queries.map((v) => (packed ? pack(v) : { bytes: v, step: 1 }));
  const scales = new Float32Array(100000);
  for (let i = 0; i < scales.length; i++) {
    const row = rows[i % rows.length];
    matrix.set(row.bytes, i * dim);
    scales[i] = row.step;
  }
  for (const count of [1000, 10000, 100000]) {
    const elapsed = [];
    const scores = new Float32Array(count);
    for (const query of queries.slice(0, 21)) {
      const start = performance.now();
      for (let i = 0; i < count; i++) scores[i] = dot(query, matrix, i * dim) * scales[i];
      elapsed.push(performance.now() - start);
      assert(scores.some((v) => Math.abs(v - 1) < (packed ? 0.01 : 1e-5)));
    }
    console.log(count, 'dot-only p95 ms', p95(elapsed.slice(1)));
  }
  console.log('text + matrix RSS MiB', Math.round(process.memoryUsage.rss() / 2 ** 20));
}
