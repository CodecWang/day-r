import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';

const [, , folder, count = '8'] = process.argv;
const n = Number(count);
assert(folder && Number.isSafeInteger(n) && n >= 2, 'Expected a JPEG directory and count >= 2');
sharp.cache(false);
const files = [];
for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !/\.jpe?g$/i.test(entry.name)) continue;
  const path = join(entry.parentPath, entry.name);
  const { width, height } = await sharp(path, { limitInputPixels: 100_000_000 }).metadata();
  if (Math.max(width, height) >= 2560) files.push({ path, size: statSync(path).size });
}
assert(files.length >= n, `Only ${files.length} eligible JPEGs`);
files.sort((a, b) => a.size - b.size || a.path.localeCompare(b.path));
const sample = Array.from(
  { length: n },
  (_, i) => files[Math.round((i * (files.length - 1)) / (n - 1))],
);
const threads = sharp.concurrency();
const capped = Math.min(2, threads);
const variants = [
  [threads, 4, '4:4:4'],
  [threads, 2, '4:4:4'],
  [threads, 2, '4:2:0'],
  [capped, 2, '4:2:0'],
  [capped, 2, '4:4:4'],
];
console.log(
  process.version,
  process.platform,
  process.arch,
  cpus()[0].model,
  sharp.versions.sharp,
  sharp.versions.vips,
  sharp.versions.aom,
  files.length,
  sample.map((f) => f.size),
);

// Same pixel-weighted, non-overlapping luma blocks as the 2026-12-11 benchmark.
function metrics(a, b, width, height) {
  assert.equal(a.length, width * height * 3);
  assert.equal(b.length, a.length);
  let error = 0;
  let score = 0;
  for (let y = 0; y < height; y += 8) {
    for (let x = 0; x < width; x += 8) {
      let sa = 0,
        sb = 0,
        aa = 0,
        bb = 0,
        ab = 0,
        pixels = 0;
      for (let j = y; j < Math.min(y + 8, height); j++) {
        for (let i = x; i < Math.min(x + 8, width); i++) {
          const k = 3 * (j * width + i);
          for (let c = k; c < k + 3; c++) error += (a[c] - b[c]) ** 2;
          const u = 0.299 * a[k] + 0.587 * a[k + 1] + 0.114 * a[k + 2];
          const v = 0.299 * b[k] + 0.587 * b[k + 1] + 0.114 * b[k + 2];
          sa += u;
          sb += v;
          aa += u * u;
          bb += v * v;
          ab += u * v;
          pixels++;
        }
      }
      const u = sa / pixels,
        v = sb / pixels;
      score +=
        (pixels * (2 * u * v + 2.55 ** 2) * (2 * (ab / pixels - u * v) + 7.65 ** 2)) /
        ((u * u + v * v + 2.55 ** 2) * ((aa + bb) / pixels - u * u - v * v + 7.65 ** 2));
    }
  }
  return [10 * Math.log10((255 ** 2 * a.length) / error), score / (width * height)];
}

function pipeline(path, size) {
  return sharp(path, { limitInputPixels: 100_000_000 })
    .rotate()
    .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true });
}
function encode(path, size, effort, chromaSubsampling) {
  return pipeline(path, size)
    .avif({
      quality: size === 2560 ? 65 : 60,
      effort,
      chromaSubsampling,
      bitdepth: 8,
    })
    .toBuffer();
}
for (const [limit, effort, chroma] of variants) {
  sharp.concurrency(limit);
  await encode(sample[0].path, 1024, effort, chroma);
}
console.log('edge threads effort chroma wall-ms cpu-ms KiB PSNR block-SSIM');
for (const size of [320, 640, 1280, 2560]) {
  const totals = variants.map(() => [0, 0, 0, 0, 0]);
  for (const [i, { path }] of sample.entries()) {
    const { data, info } = await pipeline(path, size).raw().toBuffer({ resolveWithObject: true });
    for (let j = 0; j < variants.length; j++) {
      const index = (j + i) % variants.length;
      const [limit, effort, chroma] = variants[index];
      sharp.concurrency(limit);
      const start = performance.now();
      const before = process.cpuUsage();
      const bytes = await encode(path, size, effort, chroma);
      const cpu = process.cpuUsage(before);
      const wall = performance.now() - start;
      const rgb = await sharp(bytes).raw().toBuffer();
      const row = [
        wall,
        (cpu.user + cpu.system) / 1000,
        bytes.length / 1024,
        ...metrics(data, rgb, info.width, info.height),
      ];
      row.forEach((value, k) => {
        totals[index][k] += value;
      });
    }
  }
  totals.forEach((row, i) =>
    console.log(size, ...variants[i], ...row.map((v, k) => (v / n).toFixed(k === 4 ? 5 : 2))),
  );
}
