# Incremental photo ingestion — 2026-12-15

See the [background work spec](../../product-specs/background-work.md). This
measures the actual Worker processor, not HTTP latency, queue wait or browser
paint. A photo is **browsable** when its database transaction has committed
with at least one published preview. Full completion requires all tiers.

## Observations

| Wall time | Before | After | Interpretation |
| --- | ---: | ---: | --- |
| First photo committed | 1.839 s | 0.207 s | 8.9x faster |
| All 119 browsable | 219.991 s | 9.912 s | 22.2x faster |
| Additional preview work | included | 225.771 s | Separate job, run immediately in this test |
| All 476 previews ready | 219.991 s | 235.683 s | **7.1% longer** |
| Repeat scan, no changes | 235.564 s | 0.08154 s | ~2,889x faster in this run |
| Explicit deep verification | not separate | 1.080 s | Read and hash all originals, reuse previews |

Both imports created 119 photos with zero failures. The new scan published
119 basic previews first; maintenance brought the count to 476. Sorted rows
of original hash, versioned preview path, width, height and byte size produced
identical SHA-256 digests across databases. Both repeat scans reported 119
skips, but only the new one classified 119 unchanged **before** image work.
The deep check also found 119 unchanged.

The gain is earlier availability and avoiding repeated work, not faster AVIF
encoding. Completing every tier still dominates initial import. The separate
pass rechecks originals and currently regenerates the small tier as part of
the full set. A future optimization could reuse a verified current small
tier. Do not compare the 9.912 s result to full-quality completion.

## Method and limits

- Apple M5 Pro, arm64 macOS, Node 26.14.0, Docker MySQL 8.4 over loopback,
  `LIBRARY_TIME_ZONE=Asia/Shanghai`. Input: local `~/Pictures/dayr/photos`,
  121 directory files, 119 supported photos, 499,948,066 indexed bytes
  (476.79 MiB). No original was modified. No personal filenames, original
  hashes, metadata or preview images are stored in this report.
- Baseline: pre-change working tree based on `adc6534` including the local
  required `PhotoFile.fileName` change. Each implementation used a separate
  empty DB and fresh temporary media root. `performance.now()` around each
  processor call, recording the first resolved image save. Database locks,
  writes, filesystem work and cleanup included; task submission, automation
  delay, Redis progress transport, SSE, recognition and external clients
  excluded. In production maintenance can start later.
- One run per scenario. No OS cache eviction or host isolation; other
  development and tests ran on this machine. These figures are observations,
  not throughput guarantees for NAS or evidence that a 7% difference is
  statistically significant. A migrated library without fingerprints first
  needs verification; the unchanged number is for a populated fingerprint index.

## Run sequence

Each revision used its own schema and the same input directory. The baseline
ran an initial scan followed by an unchanged repeat. The new worker ran an
initial scan, preview maintenance, an unchanged repeat and a deep scan, in
that order. Each job finished before the next started.

## Follow-up: directory read-ahead and progress

Same 119 files, two fresh databases, one initial scan and one unchanged
repeat per database on the progressive implementation (no larger-tier job).
This compares discovery scheduling, not the original pre-refactor worker.

| Discovery | First commit | All basic previews | Unchanged repeat | Intermediate progress reports |
| --- | ---: | ---: | ---: | ---: |
| A: discovery blocked by batches | 201 ms | 9.751 s | 67.7 ms | 0 |
| D: bounded concurrent read-ahead | 204 ms | 9.807 s | 66.1 ms | 11 |

The 0.6% indexing difference is within plausible run-to-run variation.
Worker reports spanned 8% at 851 ms to 97% at 9,299 ms, not a guarantee
of browser frame timing. Both fast repeats finished before the first
throttled update. The read-ahead buffer is bounded: slow mounts or larger
trees can still remain indeterminate until enumeration finishes.
