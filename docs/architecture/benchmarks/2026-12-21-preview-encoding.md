# Photo preview CPU and quality benchmark: 2026-12-21

[ADR 0009](../decisions/0009-preview-cpu.md) changes encoding cost, not the
[four size tiers](../decisions/0002-use-four-photo-preview-size-tiers.md).
The [December 11 benchmark](2026-12-11-photo-preview-compression.md) compared
formats and quality settings on 100 different JPEGs. It held effort and chroma
constant. Compare against the re-run baseline below, not across datasets.

## Reproduction

From the repository root with Worker dependencies installed:

```sh
node apps/worker/tools/preview-benchmark.mjs data/dev/photos 8
```

The tool reads local files only, writes no previews and prints aggregate
measurements, versions and sample sizes. It requires at least the requested
number of JPEGs with a long edge of at least 2560 px. Keep the directory
unchanged between runs. Of 30 eligible JPEGs, eight were selected at evenly
spaced file-size ranks including both ends. Sample bytes, in order:
1,519,358; 4,651,096; 5,649,075; 9,391,246; 11,227,265; 12,933,982;
16,191,952; 50,939,857. Neither originals nor paths are committed.

macOS arm64, Apple M5 Pro, Node 26.14.0, Sharp 0.35.6, libvips 8.18.8,
libaom 3.15.3. Native Sharp concurrency 6; capped 2. Operation cache off.
One 1024 px warmup per setting. Sequential execution, rotating variant order
per image, one measurement per combination (160 measured outputs).
Each encode starts from the original, auto-oriented, fit inside, no enlargement,
8-bit AVIF, Q60 except Q65 at 2560. Wall time includes file read, decode,
orientation, resize and encoding to memory. CPU is process user + system time
across threads. Neither includes output writes, quality comparison, queue,
database, hashing or BlurHash. This is not a scan throughput or power test.

## Mean cost per photo, four tiers summed

| Sharp threads | Effort | Chroma | Wall ms | CPU ms | KiB |
| ---: | ---: | --- | ---: | ---: | ---: |
| 6 | 4 | 4:4:4 (old) | 1443.70 | 6149.28 | 356.97 |
| 6 | 2 | 4:4:4 | 466.50 | 991.46 | 382.28 |
| 6 | 2 | 4:2:0 | 443.23 | 905.53 | 372.46 |
| 2 | 2 | 4:4:4 | 625.21 | 914.37 | 381.10 |
| 2 | 2 | 4:2:0 | 589.18 | 846.69 | 371.34 |
| 2 | 2 | Mixed (selected) | 591.10 | 850.11 | 372.29 |

Mixed sums the measured 4:4:4 rows for 320/640 and 4:2:0 for 1280/2560,
not a sixth run. Totals use rounded tier means. Against the old setting:
59.1% less wall time, 86.2% less CPU time, 4.3% more bytes. Most CPU savings
come from effort alone (83.9% less at fixed concurrency and chroma).
The thread cap trades throughput for lower simultaneous CPU demand: at
effort 2 and 4:2:0, wall time rises from 443 to 589 ms.

## Mean results by long edge

As in the earlier study, compare decoded RGB8 with an independently resized
same-size lossless RGB8 reference (here raw in memory). PSNR uses all RGB
channels. Luma SSIM uses pixel-weighted non-overlapping 8x8 blocks including
partial edges, not standard sliding-window SSIM. See the
[metric definitions](2026-12-11-photo-preview-compression.md#quality-metrics).

| Edge | Threads / effort / chroma | Wall ms | CPU ms | KiB | RGB PSNR dB | Luma block SSIM |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 320 | 6 / 4 / 444 | 84.91 | 146.86 | 6.43 | 37.69 | 0.97443 |
| 320 | 6 / 2 / 444 | 55.28 | 62.54 | 6.63 | 36.95 | 0.97038 |
| 320 | 6 / 2 / 420 | 54.44 | 61.75 | 6.38 | 35.89 | 0.97038 |
| 320 | 2 / 2 / 444 | 56.38 | 60.94 | 6.55 | 36.96 | 0.97040 |
| 320 | 2 / 2 / 420 | 56.13 | 60.57 | 6.29 | 35.89 | 0.97037 |
| 640 | 6 / 4 / 444 | 130.46 | 368.53 | 18.88 | 39.01 | 0.97220 |
| 640 | 6 / 2 / 444 | 64.72 | 90.71 | 19.47 | 38.26 | 0.96633 |
| 640 | 6 / 2 / 420 | 63.20 | 86.85 | 18.77 | 37.36 | 0.96631 |
| 640 | 2 / 2 / 444 | 71.96 | 87.57 | 19.29 | 38.27 | 0.96636 |
| 640 | 2 / 2 / 420 | 70.29 | 84.52 | 18.60 | 37.36 | 0.96632 |
| 1280 | 6 / 4 / 444 | 285.77 | 1099.79 | 59.34 | 39.34 | 0.96023 |
| 1280 | 6 / 2 / 444 | 109.24 | 211.55 | 65.05 | 38.90 | 0.95764 |
| 1280 | 6 / 2 / 420 | 104.97 | 196.08 | 62.84 | 38.30 | 0.95761 |
| 1280 | 2 / 2 / 444 | 139.19 | 195.91 | 64.70 | 38.90 | 0.95765 |
| 1280 | 2 / 2 / 420 | 133.62 | 185.36 | 62.51 | 38.30 | 0.95764 |
| 2560 | 6 / 4 / 444 | 942.56 | 4534.10 | 272.32 | 40.14 | 0.95390 |
| 2560 | 6 / 2 / 444 | 237.26 | 626.66 | 291.13 | 39.96 | 0.95319 |
| 2560 | 6 / 2 / 420 | 220.62 | 560.85 | 284.47 | 39.61 | 0.95317 |
| 2560 | 2 / 2 / 444 | 357.68 | 569.95 | 290.56 | 39.96 | 0.95319 |
| 2560 | 2 / 2 / 420 | 329.14 | 516.24 | 283.94 | 39.61 | 0.95318 |

This small, local sample does not establish visual equivalence, performance
on other hardware, AI accuracy, or behavior on HEIC, PNG, text, HDR,
animations and short sources. Inspect saturated edges, text, faces and fine
textures at viewing size before extrapolating. No thermal readings were taken.
