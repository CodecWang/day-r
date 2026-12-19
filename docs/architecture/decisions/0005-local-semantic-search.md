# 0005. Index previews locally for opt-in semantic search

Status: Accepted · 2026-12-19

## Context

Filename, tag, people and offline place matches cannot find an untagged
object in a photo. A self-hosted library should not send images to an outside
service or need a GPU. On 144 photos in the [local pilot](../benchmarks/2026-12-19-clip.md),
Chinese-CLIP RN50 on 320 px AVIF averaged 17.2 ms per image and .878 Chinese
nDCG@20. ViT-B/16 had similar ranking at 49.7 ms. These are not NAS figures.

## Decision

Keep lexical search independently available. Once enabled, supplement
keyword results with a deduplicated relevance group. Use
the worker's CPU ONNX runtime for the two RN50 FP32 encoders. A separate
BullMQ queue reconciles visible photos with persisted, versioned results.
Store one L2-normalized image vector per photo, quantized to 1024 signed
bytes plus a little-endian Float32 scale. A null vector marks a failed photo.
Changing preprocessing, weights or encoding requires a new model key.

Send submitted terms over local Redis Pub/Sub, not durable jobs. Text inference
is serialized outside the API; idle text sessions expire. Redis must be private
to the installation. All subscribed workers see a request, so deploy matching
weights and versions. No images or cached photo vectors travel over Pub/Sub.

The API selects visible candidates for the authenticated library and member
on every request. It intersects place matches before scoring. Keep a bounded
in-process vector cache for one library/revision, not a cache of permissions.
Scan in chunks, yielding between chunks, retain the best 200 by dot product
with photo ID as tie-breaker and recheck visibility when fetching the page.
Settings revisions fence stale writes and searches across reset or disable.

## Alternatives considered

Cloud captioning, a generative model and a separate vector database add
deployment or privacy costs. A worker thread in the API would duplicate
native runtime packaging. An approximate index can miss filtered matches.
Auto-tagging would turn uncertain matches into shared edits.

## Consequences

Deploy the additive schema before the application. Distribute verified ONNX
files in a separate model prerelease, not the default image. Only an explicit
administrator-owner request permits a worker download. Preserve local-only
verification. No Python or extra container is needed at runtime. Treat embeddings
as private derived data in backups. Pausing indexing does not pause search.
The worker and Redis must be available for semantic queries.

The pilot's 100k byte-vector JS scan took 127 ms P95 before database access,
above the 100 ms target. Memory and latency depend on concurrent libraries,
cache misses and filters. Measure real NAS cold starts, import contention,
query latency and large filtered libraries before adopting SIMD or ANN.
The top 200 are suggestions, not a calibrated set of all matches. Indexing
or edits between pages can change rankings. See the [product spec](../../product-specs/semantic-search.md).
