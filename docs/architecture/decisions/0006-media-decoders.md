# 0006. Keep images in Sharp and isolate HEIC decoding

Status: Accepted, 2026-12-20. Extends [0001](0001-use-avif-for-photo-previews.md)
and [0004](0004-private-preview-cache.md) for animation only.

## Context

Sharp's bundled HEIF reader can identify HEVC images without being able to
decode their pixels. Its AVIF writer cannot encode animation. A still image,
an animated image and a still with paired video have different lifecycles.
Converting every GIF to video would discard transparency and add processing
even for small files.

## Decision

- Keep Sharp for metadata, static AVIF tiers, BlurHash, face input and animated
  images. Keep original bytes and hashes unchanged. Publish at most one optional
  animation alongside the static tiers. Use a byte-preserving copy for small
  animations, bounded WebP encoding for larger ones and a poster for over-budget
  inputs. See the [media specification](../../product-specs/media.md).
- Use libheif with libde265 for the HEVC-in-HEIF exception, returning the primary image to
  Sharp without an intermediate lossy encode. Use the same decode path for
  ingestion, preview maintenance and face processing. Keep AVIF on Sharp.
- Bundle a target-native `dayr-heic` helper in Docker. Unlike `heif-dec`, it
  selects only the primary image and writes packed RGBA to stdout without
  temporary files. Verify dimensions before and after decoding. The worker
  invokes it without a shell and limits output size and running time.
- Defer video tooling until video ingestion or paired assets are supported.

## Alternatives considered

- **Custom libvips + libheif + libde265:** good native integration but requires
  maintaining platform-specific builds of Sharp and its codecs.
- **heic-decode / libheif-js:** portable, but adds a second HEIF stack, WASM
  memory and main-thread decode work without solving video support.
- **Debian FFmpeg:** adds 165–170 MB of compressed layers for video capabilities
  not needed for stills.

## Consequences

Non-Docker deployments need the helper only for HEIC. Codec availability
does not guarantee support for every phone, orientation, HDR gain map or color profile.
The preview pipeline targets SDR, not archival color reproduction. Check
codec and binary distribution terms before packaging a build.

Byte-preserving previews retain embedded metadata. They use the same
authorization, versioned storage, cleanup and private cache policy as AVIF.
Never treat them as metadata-stripped derivatives.
