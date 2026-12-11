# ADR 0002: Use four photo-preview size tiers

- Status: Accepted
- Date: 2026-12-11
- Related decision: [ADR 0001: AVIF previews](./0001-use-avif-for-photo-previews.md)
- Evidence: [Photo-preview compression benchmark](../benchmarks/2026-12-11-photo-preview-compression.md)

## Context

### Confirmed facts

- At decision time, the baseline was 256/1024/2048 px WebP previews with fixed
  middle-tier list loading and largest-tier fullscreen loading. The replacement
  needs closer-spaced sizes and responsive selection without repeated files for
  small sources.
- Four proposed tiers were measured on eight photos selected at evenly spaced
  ranks after sorting the 100-photo sample by original file size:
  - 320/640/1280 px at AVIF 60; 2560 px at AVIF 65.
  - Originals: 109,705,425 bytes (104.62 MiB).
  - Four previews combined: 6,231,236 bytes (5.94 MiB), or 5.68% of original bytes.
  - Per-photo preview/original ratios: 3.19%-6.89%.
  - The 2560 px tier accounted for 73.36% of those preview bytes.
- Originals are retained. The preview files therefore add storage; they reduce
  browsing transfer and decode requirements, not total storage relative to
  keeping originals alone.
- The product decision is to start with four tiers. A possible fifth 4K tier
  and its generation/caching policy are deferred.

### Assumptions and unresolved questions

- Approximately doubling the size limit is expected to provide useful choices
  across list sizes and fullscreen viewing without an excessive number of
  representations. The benchmark did not prove these are optimal breakpoints.
- A 2560 px maximum is an initial viewing-quality/storage tradeoff, not a
  pixel-perfect guarantee for every high-DPR or large-screen viewport.
- The eight-photo storage result is illustrative, not a whole-library estimate.
  These are large JPEG originals; small or already highly compressed sources can
  have different preview/original ratios.
- Source dimensions limit available pixels; they do not measure photographic
  sharpness. No automatic blur detector is selected by this decision.

## Decision

1. Use four long-edge ceilings: **320, 640, 1280, and 2560 px**. These are bounding
   boxes, not square crops or guaranteed output widths. Preserve aspect ratio
   and apply orientation consistently.
2. Pre-generate the applicable previews during ingestion. Do not enlarge a
   source to fill a tier.
3. Cap each ceiling at the oriented source dimensions, and deduplicate outputs
   that would have the same dimensions. Four logical ceilings do not require
   four physical files for every photo.
4. Encode non-terminal outputs at AVIF 60 and the largest available output at
   AVIF 65, as selected in ADR 0001. When one output serves several logical
   ceilings, store only the quality-65 version if it is also the terminal output.
5. Use generated previews for all browsing, including fullscreen. If none meets
   the display demand, use the largest available preview; do not fetch the
   original as an automatic browsing fallback. Originals are reserved for
   download.
6. Make actual available preview dimensions discoverable to the frontend. Select
   from existing outputs using rendered image dimensions, fit/crop behavior, and
   DPR, rather than always requesting the middle tier or assuming every tier
   exists. A `srcset` width descriptor, if used, must be the actual image width,
   not the nominal long-edge limit.
7. Preserve the existing viewing experience during resolution changes: keep the
   decoded image visible until a replacement is decoded, and do not clear it
   when resizing the window. The concrete frontend selection mechanism is not
   chosen by this ADR.
8. Do not include a fifth 4K tier in this change. Neither eager generation,
   on-demand generation, cache limits, nor eviction rules for that tier have
   been decided.

The following are policy examples, not small-source benchmark results:

| Oriented source long edge | Generated preview long edges | Terminal output at quality 65 |
| ---: | --- | ---: |
| 180 | 180 | 180 |
| 900 | 320, 640, 900 | 900 |
| 1800 | 320, 640, 1280, 1800 | 1800 |
| 6000 | 320, 640, 1280, 2560 | 2560 |

For example, a 180 px source produces one 180 px AVIF 65 preview shared by list,
cover, and fullscreen browsing. It does not cause other views to use the
original, and displaying it larger cannot create additional detail.

## Alternatives Considered

- **Keep 256/1024/2048:** Requires fewer changes, but retains the large gap
  between 256 and 1024 and the current fixed-size loading behavior.
- **Generate all four files for every source:** Simplifies nominal tier lookup,
  but stores repeated dimensions for small images. Explicit candidate metadata
  avoids that duplication without serving originals.
- **Store only one large preview:** Reduces the number of files, but makes small
  list images transfer and decode unnecessarily large resources.
- **Add a fifth 4K tier immediately:** Could improve large/high-DPR viewing,
  but its bytes were not measured and its generation policy is undecided.
  Deferred rather than presumed necessary.
- **Serve small originals directly:** Avoids an extra derivative in some cases,
  but conflicts with the selected separation between browsing previews and
  original downloads.
- **Generate every preview on demand:** Avoids eagerly creating unused sizes,
  but introduces cold-generation and cache-management behavior. Not selected
  for the initial four tiers; those mechanisms are not assumed for a future
  fifth tier either.

## Consequences

### Benefits

- Finer choices between compact lists and fullscreen viewing than the current
  three ceilings.
- No upscaled files or repeated-dimension outputs for small sources.
- A bounded initial set of derivatives, with measured modest additional bytes
  for the eight large-JPEG examples.

### Costs and follow-up

- Additional encoding work, files, and storage remain necessary. Largest-tier
  resolution has a much greater effect on storage than the smallest tiers in
  the measured sample.
- API contracts and frontend selection must handle variable candidate counts,
  actual dimensions, and a terminal size below a nominal ceiling.
- Existing three-tier assets and caches need a compatible migration strategy.
  Tier identifiers, URL versioning, and explicit rescan instructions are
  documented in [preview storage and rollout](../../storage.md#photo-previews-and-rescan-rollout),
  rather than treated as the reason for choosing four ceilings.
- Browser resizing, DPR changes, all gallery arrangements, small sources, and
  fullscreen transitions require regression coverage. The storage experiment
  itself did not validate application behavior.
- Revisit the maximum tier if actual viewing requirements justify it; do not
  treat an undecided 4K strategy as part of this accepted four-tier policy.
