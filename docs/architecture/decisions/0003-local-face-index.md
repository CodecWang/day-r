# 0003. Keep face recognition in the local worker

Status: Accepted · 2026-12-14

## Context

Self-hosted libraries need offline search on machines without discrete GPUs.
One group photo can contain multiple identities. Users expect corrections and
chosen covers to survive model changes.

## Decision

Run YuNet and SFace through the Node CPU runtime on a separate BullMQ queue.
Standard and Light share YuNet. Optional Buffalo_M runs SCRFD and ResNet50
in the same worker for licensed research use. Keep stable people
and face assignments in MySQL, separate from replaceable model embeddings.
Use local search over names and IDs, not query-time inference.

## Alternatives considered

Cloud inference violates offline operation. A whole-image semantic embedding
does not isolate individual faces. A dedicated inference container or vector
database adds deployment requirements before their benefits are measured.

## Consequences

Deployments must protect biometric data and provide compatible CPU binaries.
Comparisons grow with the number of distinct people. Switching recognizers
within the YuNet family temporarily requires space for two embedding sets.
Switching detector families requires explicit manual clearing instead of
transferring incompatible face coordinates and corrections.
See the [product spec](../../product-specs/people.md) for user flows and offline installation.

## Verification and limits

- With real models, Redis and MySQL 8.4 on macOS ARM64, a public sample and its recompressed copy grouped together, a blank image had no faces, and switching from standard to light preserved the person's name, ID and cover. Database tests cover group photos, hiding, merging, corrections and reset.
- In network-disabled Linux ARM64 and emulated x64 containers, both profiles returned one 128-dimensional vector for the sample and no faces for the blank image. The worker sets `ORT_DISABLE_TELEMETRY=1` before loading the [native runtime](https://github.com/microsoft/onnxruntime/blob/main/docs/Privacy.md).
- Physical NAS performance and accuracy on large libraries remain unverified. Current thresholds are initial values. Evaluate on authorized, identity-disjoint samples covering groups, low light, profiles, aging and similar relatives. Report detection recall, grouping pair precision (target ≥99%), recall and fragmentation alongside throughput, peak memory, disk use and upload latency. Linear comparisons grow with the number of distinct people.
