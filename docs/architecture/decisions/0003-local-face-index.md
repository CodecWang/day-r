# 0003. Keep face recognition in the local worker

Status: Accepted · 2026-12-14

## Context

Self-hosted libraries need offline search on machines without discrete GPUs.
One group photo can contain multiple identities. Users expect corrections and
chosen covers to survive model changes.

## Decision

Run YuNet and SFace through the Node CPU runtime on a separate BullMQ queue.
Use one shared detector across both recognition profiles. Keep stable people
and face assignments in MySQL, separate from replaceable model embeddings.
Use local search over names and IDs, not query-time inference.

## Alternatives considered

Cloud inference violates offline operation. A whole-image semantic embedding
does not isolate individual faces. A dedicated inference container or vector
database adds deployment requirements before their benefits are measured.

## Consequences

Deployments must protect biometric data and provide compatible CPU binaries.
Comparisons grow with the number of distinct people. Switching recognizers
temporarily requires space for two embedding sets. A new detector would need
a separate migration for existing face coordinates and corrections.
See the [product spec](../../product-specs/people.md) for verification limits.
