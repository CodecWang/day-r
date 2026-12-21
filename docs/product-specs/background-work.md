# Photo ingestion and background work

Decision: make a photo browsable before completing expensive derived work.
The [task center](task-center.md) describes user-visible history; the
[benchmark](../architecture/benchmarks/2026-12-15-ingestion.md) separates
time to browse from time to finish. This spec defines the target, not a
guarantee that all maintenance actions are available on older deployments.

## 1. Incremental discovery

- Start scan on the current library card, Scan all in Content sources
  and Deep check in Task center require
  a loaded, enabled source and a confirmed absence of active scans.
- Default scans enumerate enabled sources, respecting exclusions and storage
  boundaries. Match **files**, not photos, by source, relative path, size and
  high-resolution modification time. An unchanged file needs no content read,
  hash, decoder, encoder or photo update. Missing fingerprints require one
  verification. A deep check ignores fingerprints but still reuses matches.
- Hash new/changed files before decoding. Identical bytes within a library
  share a photo. Across libraries only [derived media](../storage.md#shared-media-assets)
  is reused, not personal or library state. Establish new
  links before pruning orphans. Do not infer deletion from an interrupted,
  unreadable or stale scan. Revalidate source identity and file stability at
  publication. A change with identical size and timestamp requires deep check.
- An image over the 100,000,000-pixel input limit still counts as a failure
  and its path stays present. Only this failure permits reconciliation of
  other confirmed missing files; any other image failure blocks it.
- Throttle progress writes; always flush terminal state. Keep expensive work
  outside library mutation locks, coordinate publication with resource cleanup.
- Read up to 4,096 paths ahead of indexing. While discovery is incomplete,
  report processed files without guessing the denominator. Once enumeration
  finishes, show determinate indexing progress, capped at 99% until the
  reconciliation stage ends. Never delay a fast scan to show the animation.

## 2. Progressive import

Stream discovery into bounded batches. Save dimensions, orientation-aware
ratio, capture time (file time fallback), EXIF, BlurHash and a 320px bounding
preview together. Preview maintenance alone must not move the timeline.
Prefer interactive uploads and requested previews to bulk work. A separate
resumable preview job fills 640/1280/2560px tiers up to native resolution.
The same job creates [bounded animation previews](media.md). An animation
limit results in a partial task with a static poster, not a cleanup failure.
Use the largest available tier as fallback. Track derived versions independently;
retrying a failed job must not require reimporting originals.
In the viewer, show a non-blocking notice when only the basic tier exists
and the original is larger. Show a spinner only while a preview batch is
running, otherwise a static pending label. This is batch activity, not a
per-photo ETA. Hide it for native-size small images and when larger tiers arrive.

## 3. Automation

On source changes and periodically, reconcile eligible files. Watch events
are hints, not proof of deletion: debounce bursts, avoid unfinished copies,
coalesce concurrent work and keep periodic checks for lost events and NAS
mounts. Never automatically confirm an empty mount. Quarantine suspicious
mass disappearance and require repeated evidence for individual deletions.
Manual refresh remains available even when watching is off.

Record the source revision and scan time together on successful reconciliation,
including manual scans. At startup scan only overdue, new or reconfigured
sources. Do not postpone the deadline on restart. Retry failed automatic scans
after one interval from the latest attempt for that source revision and scan
time. A lost queue submission is recovered with the same task ID after five
minutes, not recorded as a new scan. This also applies to watch-triggered work.

## 4. Controls

| Work | Normal action | Advanced action |
| --- | --- | --- |
| Scan | Refresh now | Verify every hash |
| Upload | Submit selected files | Retry from available originals |
| Preview | Automatically fill outdated tiers | Regenerate previews |
| Capture information | Backfill outdated metadata and missing capture times | Reread metadata without replacing existing capture times |
| Faces | Opt-in, process outstanding photos per model | Retry failures or rebuild features for the active model without clearing identities |

Keep history even for hidden idle maintenance. Missing optional EXIF fields
are not an outdated extraction. No global reset. Show discovery without a
fake percentage, then progress and distinct unchanged, duplicate, updated,
new, failed and removed counts. Completion of indexing means browsable,
not that preview generation or recognition finished.

## 5. Notifications

Use one browser SSE connection for invalidations, HTTP for commands and
authoritative snapshots. Publish after DB changes; resync on connection and
reconnection. Fall back to polling on transport failure. Preserve history,
unread completions and explicit error states. Throttle intermediate events
without dropping terminal state. Redis is not the source of truth.
