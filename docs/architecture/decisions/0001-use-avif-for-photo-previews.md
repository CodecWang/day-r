# ADR 0001: Use AVIF for photo previews

- Status: Accepted
- Date: 2026-12-11
- Decision 3 amended by [ADR 0009: Preview CPU cost](0009-preview-cpu.md) on 2026-12-21.
- Related decision: [ADR 0002: Four size tiers](./0002-use-four-photo-preview-size-tiers.md)
- Evidence: [Photo-preview compression benchmark](../benchmarks/2026-12-11-photo-preview-compression.md)

## Context

### Confirmed facts

- At decision time, the baseline was Sharp-generated WebP previews at quality
  80, with three long-edge limits of 256/1024/2048 px.
- The product decision is to use generated previews for browsing, including
  fullscreen viewing, and reserve originals for download.
- The local benchmark compared 100 approximately 24 MP JPEGs at five size limits,
  producing 2,500 outputs across WebP 80 and AVIF 50/55/60/65.
- At a 2560 px long-edge limit, the measured per-image means were:

  | Encoding | Size, KiB | Bytes saved vs WebP 80 | RGB PSNR, dB | Luma block SSIM |
  | --- | ---: | ---: | ---: | ---: |
  | WebP 80 | 582.85 | 0.00% | 36.789 | 0.97521 |
  | AVIF 60 | 427.69 | 26.62% | 36.897 | 0.97272 |
  | AVIF 65 | 485.52 | 16.70% | 37.624 | 0.97673 |

- AVIF 65 increased bytes by 13.52% over AVIF 60 at 2560 px. At both 2048 and
  2560 px, all 100 AVIF 65 files remained smaller than their WebP 80 counterparts.
- AVIF 50/55 saved more bytes, but both measured quality metrics were lower on
  average than WebP 80 at every tested size. Their size reductions are not
  evidence of equal visual quality.
- AVIF required more encoding and server-side decoding time in this experiment.
  The AVIF 65 measurements came from a supplementary pass; its timing comparison
  with the earlier variants is indicative, not a simultaneous controlled test.

### Assumptions and unresolved questions

- Import-time encoding work is expected to be amortized over repeated browsing.
  The actual CPU budget and import-throughput requirements have not been set.
- The chosen parameters are expected to be an acceptable visual tradeoff, but
  the metrics do not establish perceptual equivalence. In particular, block
  SSIM here is not standard sliding-window SSIM or MS-SSIM.
- Support for AVIF is an explicit requirement for browsers viewing newly
  generated previews; universal browser/WebView compatibility is not assumed.
- Screenshots, transparency, HDR, animation, small originals, and mobile-device
  performance were not established by this JPEG-only sample.

## Decision

1. Use AVIF as the primary format for generated photo previews; retain originals
   unchanged. AVIF generation is not a replacement for retaining originals.
2. Keep Sharp for preview generation. The experiment used the installed Sharp
   pipeline; no replacement library was shown to be necessary.
3. Use the measured starting configuration: 8-bit AVIF, `effort: 4`, and
   `chromaSubsampling: '4:4:4'`.
4. Use `quality: 60` for non-terminal preview tiers and `quality: 65` for the
   largest available preview of each photo, which also serves fullscreen viewing.
   The size and small-source rules are defined in ADR 0002.
5. Generate each preview directly from the original, not from another lossy
   preview. Keep the existing no-enlargement behavior.
6. Treat `quality` as a codec-specific encoder setting, not a compression
   percentage or a value comparable numerically with WebP quality.
7. Generate only AVIF for new previews, without a second WebP fallback set.
   Continue reading existing WebP previews until an explicit rescan replaces
   them. Do not start a whole-library re-encoding operation on application startup.

These are initial parameters, not a claim that AVIF is always smaller or
visually superior for every source. Color/HDR policy and target-device
performance still require validation. See [preview storage and rollout](../../storage.md#photo-previews-and-rescan-rollout)
for resource metadata, cache versioning, and rescan behavior.

## Alternatives Considered

- **Keep WebP 80:** Preserves the existing pipeline and avoids the measured AVIF
  processing overhead. Not selected as the primary format because AVIF 60/65
  reduced preview bytes in this sample at the selected quality tradeoffs.
- **Use AVIF 50 or 55 throughout:** Produced larger byte savings, but lower
  average quality metrics. Not selected as the default for a photo-viewing
  product, especially when fullscreen viewing does not fetch originals.
- **Use AVIF 60 throughout:** Saves more space than quality 65. Not selected for
  the largest preview because quality 65 improved both average metrics for an
  additional approximately 13.5%-13.7% in bytes at 2048/2560 px.
- **Use AVIF 65 throughout:** Improves the measured quality metrics but spends
  more bytes on every list image. Not selected as the general list-tier policy.
- **Generate AVIF and WebP for every tier:** May provide compatibility fallback,
  but adds representations, storage, and encoding work. Not selected: browsers
  must support AVIF for new previews.

## Consequences

### Benefits

- Lower preview storage and transfer bytes than the existing WebP baseline in
  the tested photographic workload.
- A more conservative quality setting for fullscreen viewing while retaining a
  smaller list-image setting.
- The existing Sharp-based architecture can be retained.

### Costs and follow-up

- More import-time encoding work and potentially more client decoding work.
  Server-side decode timings do not predict mobile-browser latency.
- Preview files remain additional storage alongside originals.
- AVIF support is required for new previews. Representative visual checks remain
  necessary; the sample is not a compatibility or perceptual-quality certification.
- Worker output, API content types and preview metadata, frontend consumers,
  existing assets, and caches must remain consistent during rollout. Existing
  photos are upgraded by rescanning, not by an implicit startup migration.
