# Preview HTTP cache benchmark — 2026-12-15

This compares the API before and after [ADR 0004](../decisions/0004-private-preview-cache.md).
It measures fetching the same 119 already-generated previews, not
[scanning originals or generating previews](2026-12-15-ingestion.md).

## Results

Elapsed wall time to consume all 119 responses, in milliseconds.
Each cell reports the **median of five runs** and the observed min–max.

| Browser network | Scenario | Before | After | Interpretation |
| --- | --- | ---: | ---: | --- |
| Loopback | Empty browser cache | 150.0 (143.8–161.5) | 148.4 (147.2–154.3) | Similar |
| Loopback | Repeat with fresh cache | 150.7 (141.5–164.6) | 10.2 (9.2–10.3) | 14.8× faster |
| Loopback | Forced revalidation | 147.1 (141.4–161.0) | 136.2 (130.1–148.1) | 7.4% less time |
| Simulated 40 Mbit/s, 20 ms | Empty browser cache | 527.8 (508.6–555.5) | 527.9 (514.8–542.2) | Similar |
| Simulated 40 Mbit/s, 20 ms | Repeat with fresh cache | 533.7 (514.1–551.1) | 11.3 (10.8–16.3) | 47.2× faster |
| Simulated 40 Mbit/s, 20 ms | Forced revalidation | 515.5 (511.6–560.6) | 452.7 (448.9–461.6) | 12.2% less time |

The following counts and byte totals were identical across all measured
rounds and both network profiles. HTTP status counts come from Fastify,
not the browser's `fetch` response, which exposes cached content after a 304.

| Scenario | API responses before → after | Image bytes sent before → after | Chromium `transferSize` before → after (bytes) |
| --- | --- | ---: | ---: |
| Empty cache | 119 × 200 → 119 × 200 | 1,193,780 → 1,193,780 | 1,229,480 → 1,229,480 |
| Fresh repeat | 119 × 200 → 0 requests | 1,193,780 → 0 | 1,229,480 → 0 |
| Forced revalidation | 119 × 200 → 119 × 304 | 1,193,780 → 0 | 1,229,480 → 35,700 |

Chromium Resource Timing estimates response header overhead at 300 bytes
per network response here. The 97.1% reduction in reported transfer size
for revalidation is **not** a packet capture. All scenarios returned the
full 1,193,780 bytes to the consumer. A fresh hit avoided the entire backend
path; a 304 still paid for the network round trip, proxy, visibility query
and path checks. There was no meaningful cold-load improvement.

## Method and reproduction

1. On an Apple M5 Pro (macOS arm64, Node 26.14.0), use the Worker to index
   `~/Pictures/dayr/photos` in a disposable MySQL 8.4 database and temporary
   media directory. Keep the 119 basic AVIF previews only: 320 px long edge,
   2,692–20,340 bytes each. Exclude generation and metadata listing from timing.
2. Run the Fastify API from `b7e6206` (`private, no-cache`, no validator)
   and the working tree implementing ADR 0004 against those same rows and
   files, sharing the current DAO and DTO dependencies. Route requests through
   the same production Next.js proxy, switching the API origin between runs.
   Use the same ordered set of `type=sm&v=<advertised version>` URLs throughout.
3. Use Playwright Chromium 159.0.8154.6 without request interception. In a
   fresh browser context per revision and round, use a same-origin blank page
   and six parallel fetch loops. Measure `performance.now()` from the first
   dispatch until all response bodies have been consumed with `arrayBuffer()`.
   Make three passes without clearing the HTTP cache: `cache: 'default'`,
   `cache: 'default'` again, then `cache: 'no-cache'`. The last pass forces
   validation without waiting 24 hours; it does not disable the cache.
4. Clear resource timing entries and API counters between passes. Check for
   119 resource entries, the expected total body size and actual 200/304
   counts. Discard one warm-up cycle per revision. Alternate revision order
   across five paired rounds for each profile. Use unthrottled loopback and
   Chromium CDP network emulation (20 ms latency, 5,000,000 bytes/s each way).

These numbers isolate HTTP caching, not React Query, decoded image reuse,
gallery rendering, or time to first paint. Only the **browser** starts cold;
database and OS caches are not flushed. The simulated profile is not a NAS
measurement. Larger tiers, unversioned avatars, cache eviction, device
restarts and real-world cache hit rates were not measured.
