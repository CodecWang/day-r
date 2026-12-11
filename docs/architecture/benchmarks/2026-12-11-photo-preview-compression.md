# Photo-preview compression benchmark: 2026-12-11

## Purpose and related decisions

This report preserves the measured evidence separately from the architectural
choices:

- [ADR 0001: Use AVIF for photo previews](../decisions/0001-use-avif-for-photo-previews.md)
- [ADR 0002: Use four photo-preview size tiers](../decisions/0002-use-four-photo-preview-size-tiers.md)

The ADRs contain the decision and the small subset of metrics needed to explain
it. This report contains the test conditions, detailed aggregate results, and
limits on their interpretation.

## Dataset and scope

### Confirmed test inputs

- 100 local JPEG originals, totaling 1,318,701,741 bytes.
- Original file sizes: mean 12.58 MiB (13,187,017.41 bytes), minimum 5.58 MiB
  (5,849,496 bytes), maximum 24.52 MiB (25,709,312 bytes).
- Dimensions: 4032 x 6048 or 6048 x 4032, approximately 24 MP.
- Color space reported by Sharp: sRGB; embedded ICC profiles were present.
- Main experiment: five long-edge limits (256, 640, 1024, 2048, 2560 px) and five
  encodings, yielding 2,500 outputs.
- Initial pass: WebP 80 and AVIF 50/55/60. Supplementary pass: AVIF 65, with the
  same installed codec versions and settings.
- Four-tier storage experiment: eight of those originals, selected at evenly
  spaced file-size ranks including the smallest and largest. It used the actual
  proposed ceilings of 320/640/1280/2560 px, not interpolated size estimates.
- Original file sizes and modification times were verified unchanged.

The main experiment's five ceilings are measurement points, not the accepted
four-tier production policy.

### Coverage not established

This single-directory sample does not establish results for screenshots,
transparent images, HDR, animation, low-resolution originals, other export
pipelines, every browser/WebView, or mobile-device performance. It is not a
representative statistical sample of every future photo library.

## Environment

| Component | Value |
| --- | --- |
| Platform | macOS, arm64 |
| CPU | Apple M5 Pro, 18 logical CPUs reported |
| Node.js | 26.14.0 |
| Sharp | 0.35.6 |
| libvips | 8.18.8 |
| libaom | 3.15.3 |
| libheif | 1.23.7 |
| libwebp | 1.6.0 |
| Sharp concurrency | 6 |
| Sharp operation cache | Disabled |

These versions describe the experiment, not a new runtime-version requirement.

## Method

### Encoding and reference generation

Every encoded output started from the original JPEG, independently of other
lossy outputs. The common Sharp pipeline was:

```js
sharp(originalPath, { limitInputPixels: 100_000_000 })
  .rotate()
  .resize({
    width: longEdgeLimit,
    height: longEdgeLimit,
    fit: 'inside',
    withoutEnlargement: true,
  });
```

Encoders:

```js
// Existing implementation baseline:
pipeline.webp({ quality: 80 });

// Separate outputs for quality 50, 55, 60, and 65:
pipeline.avif({
  quality,
  effort: 4,
  chromaSubsampling: '4:4:4',
});
```

AVIF output used the default 8-bit depth. AVIF 4:2:0 and other effort settings
were not tested. Quality numbers are encoder-specific, not equivalent quality
levels across formats.

For each source and size, a reference was independently oriented and resized
using the same Sharp defaults, converted to sRGB RGB8, and saved as lossless
PNG. Metrics compared decoded RGB8 output against this same-size reference.
They do not measure losses already present in the input JPEG or compare a
smaller preview directly against full-resolution source pixels.

### Timing and execution

- Each output was encoded once; results are not repeated-run confidence
  intervals.
- Work ran sequentially, with one 1024 px warmup per encoding and warm
  filesystem-cache conditions. The initial pass rotated encoding order across
  photos and sizes.
- Encode wall time covered construction of the original-file Sharp pipeline
  through encoded `toBuffer`, including reading, decoding, orientation,
  resizing, and encoding. File writing, reference generation, and metric
  calculation were excluded.
- Decode wall time covered Sharp/libvips conversion from the encoded buffer to
  sRGB RGB8 raw pixels. It is **not browser or mobile decode time**.
- AVIF 65 ran later in a separate sequential pass and reused the lossless
  references. Other encodings were not re-timed. Cross-pass timing comparisons
  are indicative, not controlled simultaneous comparisons.
- The initial pass took 1,272.23 seconds; the AVIF 65 pass took 405.82 seconds.
  These include reference/metric/reporting work and must not be interpreted as
  encoding-only ingestion throughput.
- Whole-process peak RSS was 697.30 MiB in the initial pass and 638.14 MiB in
  the supplementary pass. Both include buffers and metric work; neither is a
  per-codec memory comparison.

### Quality metrics

- **RGB PSNR:** mean squared error over all RGB8 channel samples, converted as
  `10 * log10(255 * 255 / MSE)`. Identical pixels have infinite PSNR.
- **Luma block SSIM:** diagnostic SSIM calculated on non-overlapping 8 x 8
  blocks, with partial edge blocks included. Luma is
  `0.299 * R + 0.587 * G + 0.114 * B`; variances and covariance use population
  normalization. Constants are `C1 = (0.01 * 255)^2` and
  `C2 = (0.03 * 255)^2`. Each block's score is weighted by its pixel count:

  ```text
  SSIM = ((2 * meanA * meanB + C1) * (2 * covariance + C2))
       / ((meanA^2 + meanB^2 + C1) * (varianceA + varianceB + C2))
  ```

Block SSIM is **not standard Gaussian sliding-window SSIM, MS-SSIM, or
SSIMULACRA2**. Neither it nor PSNR establishes perceptual equivalence. No
controlled subjective-quality study was performed. Metric sanity checks
included identical images, inverted pixel values, and black/white extremes.

## Main experiment results

Every row covers all 100 originals. KiB means 1024 bytes; times and quality
scores are per-output arithmetic means. Savings are calculated from total
encoded bytes against WebP 80 at the same size, not from averaged individual
percentages. "SSIM >= WebP" counts individual outputs, not just mean scores.

| Long edge | Encoding | Mean KiB | Bytes saved, % | Encode ms | Sharp decode ms | RGB PSNR, dB | Block SSIM | SSIM >= WebP |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 256 | WebP 80 | 11.17 | 0.00 | 87.81 | 1.52 | 32.846 | 0.97950 | 100/100 |
| 256 | AVIF 50 | 5.66 | 49.33 | 125.49 | 2.04 | 30.170 | 0.93798 | 0/100 |
| 256 | AVIF 55 | 6.75 | 39.57 | 128.13 | 2.01 | 31.106 | 0.95226 | 0/100 |
| 256 | AVIF 60 | 8.33 | 25.48 | 135.09 | 2.26 | 32.413 | 0.96610 | 4/100 |
| 256 | AVIF 65 | 9.48 | 15.20 | 161.57 | 2.48 | 33.247 | 0.97301 | 16/100 |
| 640 | WebP 80 | 52.98 | 0.00 | 99.96 | 4.31 | 34.299 | 0.97738 | 100/100 |
| 640 | AVIF 50 | 26.06 | 50.81 | 193.22 | 6.89 | 31.972 | 0.94675 | 1/100 |
| 640 | AVIF 55 | 31.35 | 40.82 | 206.19 | 6.96 | 32.869 | 0.95818 | 3/100 |
| 640 | AVIF 60 | 38.93 | 26.52 | 221.39 | 7.87 | 34.153 | 0.96951 | 20/100 |
| 640 | AVIF 65 | 44.40 | 16.20 | 240.43 | 8.60 | 34.947 | 0.97504 | 36/100 |
| 1024 | WebP 80 | 121.47 | 0.00 | 135.53 | 7.61 | 34.994 | 0.97675 | 100/100 |
| 1024 | AVIF 50 | 59.47 | 51.04 | 325.62 | 14.49 | 32.774 | 0.94945 | 2/100 |
| 1024 | AVIF 55 | 71.68 | 40.99 | 350.73 | 14.56 | 33.664 | 0.96005 | 8/100 |
| 1024 | AVIF 60 | 89.00 | 26.73 | 377.93 | 16.21 | 34.931 | 0.97060 | 30/100 |
| 1024 | AVIF 65 | 101.40 | 16.52 | 400.64 | 17.89 | 35.716 | 0.97567 | 43/100 |
| 2048 | WebP 80 | 405.64 | 0.00 | 435.22 | 21.54 | 36.277 | 0.97572 | 100/100 |
| 2048 | AVIF 50 | 199.07 | 50.93 | 1005.12 | 51.17 | 34.195 | 0.95347 | 5/100 |
| 2048 | AVIF 55 | 239.86 | 40.87 | 1087.29 | 48.62 | 35.073 | 0.96286 | 16/100 |
| 2048 | AVIF 60 | 297.51 | 26.66 | 1184.04 | 55.52 | 36.335 | 0.97219 | 41/100 |
| 2048 | AVIF 65 | 338.13 | 16.64 | 1252.99 | 60.77 | 37.089 | 0.97659 | 69/100 |
| 2560 | WebP 80 | 582.85 | 0.00 | 514.30 | 30.43 | 36.789 | 0.97521 | 100/100 |
| 2560 | AVIF 50 | 287.08 | 50.75 | 1338.27 | 74.87 | 34.814 | 0.95561 | 7/100 |
| 2560 | AVIF 55 | 345.40 | 40.74 | 1458.34 | 71.61 | 35.672 | 0.96420 | 21/100 |
| 2560 | AVIF 60 | 427.69 | 26.62 | 1597.96 | 81.29 | 36.897 | 0.97272 | 44/100 |
| 2560 | AVIF 65 | 485.52 | 16.70 | 1696.38 | 89.80 | 37.624 | 0.97673 | 73/100 |

### Observations, not universal guarantees

- At 2048/2560 px, AVIF 60 reduced bytes by approximately 26.6%-26.7% relative
  to WebP 80, but mean block SSIM was lower.
- At those same sizes, AVIF 65 reduced bytes by approximately 16.6%-16.7%;
  both mean quality metrics exceeded WebP 80. All 100 files at each size were
  smaller than WebP 80, but only 69/73 of them respectively matched or exceeded
  WebP's block SSIM. An improved mean is not a per-photo guarantee.
- Increasing quality from 60 to 65 added 13.66%/13.52% in bytes at
  2048/2560 px and increased mean RGB PSNR by approximately 0.75/0.73 dB.
- The approximately 50% savings at quality 50 cannot be presented as a
  matched-quality improvement over WebP 80.
- The increased server-side decode time is a reason to measure target clients,
  not proof of a specific browser performance regression.

## Four-tier storage experiment

The eight samples below were selected at sorted file-size ranks
0, 14, 28, 42, 57, 71, 85, and 99 (zero-based). Sample identifiers deliberately
omit private source names and paths.

Actual settings: 320/640/1280 px at AVIF 60; 2560 px at AVIF 65. Other settings
matched the main experiment. Existing 640/2560 outputs were reused; 320/1280
outputs were newly encoded from the originals and decoded to validate them.
Every sample was large enough to produce all four distinct sizes.

All file-size columns below are exact logical **bytes**, not filesystem
allocated blocks. PNG references and other benchmark variants are excluded.

| Sample | Original | 320 | 640 | 1280 | 2560 | All four | % of original |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 5849496 | 5524 | 14510 | 41296 | 125474 | 186804 | 3.1935 |
| 2 | 9014699 | 9452 | 27885 | 87146 | 304094 | 428577 | 4.7542 |
| 3 | 11075188 | 12249 | 38457 | 126400 | 439829 | 616935 | 5.5704 |
| 4 | 11694731 | 11293 | 36801 | 118199 | 381287 | 547580 | 4.6823 |
| 5 | 13670781 | 12504 | 41298 | 144523 | 521390 | 719715 | 5.2646 |
| 6 | 14901829 | 14911 | 46239 | 157871 | 605529 | 824550 | 5.5332 |
| 7 | 17789389 | 17185 | 60615 | 221873 | 835112 | 1134785 | 6.3790 |
| 8 | 25709312 | 19476 | 75319 | 318887 | 1358608 | 1772290 | 6.8936 |
| Total | 109705425 | 102594 | 341124 | 1216195 | 4571323 | 6231236 | 5.6800 |

- Original files: 104.62 MiB; four previews: 5.94 MiB.
- The combined previews add 5.68% relative to original bytes in these samples.
  Keeping originals plus previews requires 115,936,661 bytes, not just the
  preview bytes.
- Shares of preview bytes: 320 = 1.65%, 640 = 5.47%, 1280 = 19.52%,
  2560 = 73.36%.
- This result does not measure small-source dimension deduplication, prove
  optimal breakpoints, or establish that 5.68% is the whole-library overhead.
- A 4K preview was not encoded in this experiment. Earlier pixel-area estimates
  for a fifth tier are not measured file-size results and are not used as
  evidence of an actual 4K storage cost.

## Validation and reproducibility limits

- All 2,500 main outputs were decoded with Sharp; dimensions, record uniqueness,
  and file sizes were checked.
- Local Chromium successfully decoded all 25 size/encoding combinations for the
  first photograph in the offline comparison page. The page also passed
  synchronized-scroll, AVIF 60/65 selection, last-photo selection, and
  mobile-viewport layout checks with no external network requests. This is
  functional validation, not a mobile-device performance test or validation of
  the future application's responsive preview integration.
- To repeat the method, use the recorded versions, encoder options, common
  resize pipeline, same-size reference construction, metric definitions, and
  sampling rules. Preserve per-output byte counts and timings before calculating
  aggregates. More runs and target-device tests are needed for performance
  conclusions.
- Private originals, generated images, local filesystem paths, and the complete
  per-output local artifact set are not committed here. This report preserves
  aggregate measurements and anonymized storage records; the repository alone
  cannot reproduce the exact results without the original input dataset.
