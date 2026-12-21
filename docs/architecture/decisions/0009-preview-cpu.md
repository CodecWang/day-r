# ADR 0009: Reduce preview encoding CPU cost

- Status: Accepted
- Date: 2026-12-21
- Amends decision 3 of [ADR 0001](0001-use-avif-for-photo-previews.md)
- Evidence: [Encoding benchmark](../benchmarks/2026-12-21-preview-encoding.md)

## Context

The original comparison selected AVIF and quality levels but did not vary
effort or chroma. Sustained encoding on a laptop now makes CPU cost a priority.
The [four ceilings](0002-use-four-photo-preview-size-tiers.md) serve responsive
browsing, not just compression. Changing those or Q60/terminal Q65 would
confound the comparison and alter fullscreen or small-source behavior.

## Decision

Keep those ceilings, quality settings and 8-bit output. Use effort 2. Use
4:2:0 only for JPEG sources at actual output long edges of at least 1280 px.
Keep 4:4:4 for smaller images and other formats where the chroma tradeoff was
not measured. Default to at most two libvips threads per image.

## Alternatives Considered

- Effort 4: best measured quality, but 6149 CPU ms per four tiers versus
  850 for the selected policy on the tested Mac.
- Effort 2, all 4:2:0: saves just 0.95 KiB and 3.42 CPU ms more per photo
  at two threads while losing 1.07/0.91 dB at 320/640 relative to mixed.
- Effort 2, all 4:4:4: recovers 0.60/0.35 dB at 1280/2560 but adds
  8.81 KiB and 64.26 CPU ms per photo relative to mixed.

## Consequences

Accept 4.3% more preview bytes and lower measured fidelity than the old
baseline (2560 px: 40.14 to 39.61 dB, block SSIM 0.95390 to 0.95318).
This is not evidence of identical perceived quality. Do not invalidate
existing files solely for this change. Ordinary completion can reuse the
initial poster and BlurHash; forced maintenance regenerates both.
