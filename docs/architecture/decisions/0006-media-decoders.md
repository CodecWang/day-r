# 0006. Keep images in Sharp and isolate FFmpeg decoding

Status: Accepted, 2026-12-18. Extends [0001](0001-use-avif-for-photo-previews.md)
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
- Use FFmpeg for the HEVC-in-HEIF exception, returning the primary image to
  Sharp without an intermediate lossy encode. Use the same decode path for
  ingestion, preview maintenance and face processing. Keep AVIF on Sharp.
- Discover local FFmpeg and FFprobe binaries in the worker. Do not require them
  for other images, invoke a shell, or expose original-file URLs. Check codec
  availability and validate the actual decoded dimensions: an HEVC decoder
  alone does not guarantee support for tiled HEIC.
- Reserve video decoding and future Live Photo motion resources for FFmpeg.
  Neither video ingestion nor paired-asset management ships in this phase.

## Alternatives considered

- **Custom libvips + libheif + libde265:** good native integration but requires
  maintaining platform-specific builds of Sharp and its codecs.
- **heic-decode / libheif-js:** portable, but adds a second HEIF stack, WASM
  memory and main-thread decode work without solving video support.
- **FFmpeg for everything:** unnecessary subprocesses for ordinary photos;
  H.264 MP4 does not preserve transparent GIF backgrounds.

## Consequences

Deployments that need HEIC must supply tested binaries. On Apple Silicon,
FFmpeg 9.0.1 assembled a synthetic 4032×3024 HEIC from 48 tiles. This is not
a guarantee for every phone, orientation, HDR gain map or color profile.
The preview pipeline targets SDR, not archival color reproduction. Check
codec and binary distribution terms before packaging a build.

Byte-preserving previews retain embedded metadata. They use the same
authorization, versioned storage, cleanup and private cache policy as AVIF.
Never treat them as metadata-stripped derivatives.
