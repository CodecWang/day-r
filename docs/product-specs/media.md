# Media previews

## Phase 1: stills and animated images

The library shows one photo per original, not one per frame. Keep the original
unchanged. Scan and upload publish a static AVIF poster first. The preview job
adds higher-resolution stills and, when eligible, a single motion resource.
Use decoded format and frame count to identify multi-frame GIF and WebP.
Single-frame images, AVIF and multipage documents do not get animation controls.

### Animation policy

Check the hard limits before decoding all frames. Sizes are binary (1 MiB =
1,048,576 bytes). All limits are inclusive; crossing **any** limit moves the
image out of that category.

| Decision | Conditions | Result |
| --- | --- | --- |
| Safety limit | Over 50 MiB, 300 frames, 30 s per loop or 100,000,000 total canvas pixels | Static only; report the limit in preview task details. |
| Small | At most 1 MiB, then long edge ≤800 px, ≤100 frames and ≤10 s per loop | Copy the original GIF/WebP bytes into private preview storage, including embedded metadata. |
| Other eligible animation | Within hard limits but not small | Animated WebP, quality 80, long edge ≤1280 px, no enlargement. Keep timing, loop and transparency. |
| Encoded output over 10 MiB | Do not publish the oversized animation | Static only; report the limit in preview task details. |

Duration is the sum of frame delays, not multiplied by the loop count. Check
pixel cost as width × frame height × frame count, even for tiny compressed
files. A policy-limited poster is complete for maintenance, not retried on
every poll. Read or encode failures are errors, not a successful limit skip.

Show an animation badge only when playback exists. Do not animate the list,
album covers or prefetched neighbors. Play in the active viewer, including
selection and trash previews. Reduced motion requires explicit play. Stop,
navigation and close remove the animation. Keep a still and retry on failure.

### HEIC

Use the worker's libheif decoder (included in Docker) for HEVC stills. Preserve the original
metadata, deduplication hash and oriented aspect ratio. Decode a complete still,
not a single tile. Use the same orientation for the viewer and face coordinates.
Report a missing decoder or unreadable input without blocking unrelated photos.
After installing compatible binaries, restart the worker and rescan failed files.

## Later phases (not implemented)

- Pair Apple HEIC/JPEG and MOV by content identifier, not filename alone.
  Read Android Motion Photo container metadata to locate embedded video.
- Keep a single gallery item. Define ownership, deduplication, recovery and
  deletion of paired files before allowing disk modifications. Preserve the
  primary still if motion is unavailable.
- Use FFprobe for streams and FFmpeg for compatible remux or bounded video
  transcode. Prefer inline MP4 with H.264 and optional AAC for playback. Keep
  audio muted initially and return to the still after motion playback.
- Standalone video, seeking, HDR fidelity and hardware acceleration are separate
  work. See [ADR 0006](../architecture/decisions/0006-media-decoders.md).
