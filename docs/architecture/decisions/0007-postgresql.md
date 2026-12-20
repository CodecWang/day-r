# 0007. Use PostgreSQL for the DayR database

Status: Accepted, 2026-12-20. Updates the storage choice in [0003](0003-local-face-index.md)
and retains the ranking policy of [0005](0005-local-semantic-search.md).

## Context

The [database pilot](../benchmarks/2026-12-20-database.md) measured 100k
visible-scope counts at 15.83 ms median on PostgreSQL vs 198.55 ms on MySQL.
First pages were sub-millisecond on both. At 100k synthetic vectors pgvector
halfvec HNSW achieved 99.95% top-200 overlap with FP32 at 8.69 ms warm P95.
The latter requires a different retrieval implementation, not just a new driver.

## Decision

Use PostgreSQL 17 as the only relational backend. Ship a pgvector-capable
image, but require no extension for phase one. Keep quantized CLIP and face
embeddings as `bytea`, the current JS scoring and visibility checks, and
existing pagination. Use UTC database sessions and stable runtime paths.
Keep a dedicated session advisory lock across mutation and filesystem cleanup.

## Alternatives considered

- MySQL plus keyset pagination fixes deep scrolling but not candidate transfer.
- MariaDB is smaller and loaded the existing schema, but its ANN recall was
  more sensitive to configuration on our sample (94% R@200 at M24).
- A separate vector service adds synchronization, backup and access-control
  work. Maintaining two primary SQL dialects would double the release matrix.

## Consequences

This is a fresh-install boundary, not an in-place upgrade. Keep existing
MySQL installations pinned to their matching release. Never reuse their
database files or queue with an empty PostgreSQL library. No historical
metadata importer is provided. A separate decision should validate native
ranking on real images, filtered recall and memory before replacing INT8.
