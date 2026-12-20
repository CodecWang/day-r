# 0008. Rank images and page galleries in PostgreSQL

Status: Accepted, 2026-12-20. Supersedes the retrieval and storage portions of
[0005](0005-local-semantic-search.md) and the transitional schema of
[0007](0007-postgresql.md).

## Context

The [database pilot](../benchmarks/2026-12-20-database.md) found that fetching
95k candidate IDs already cost 483 ms P95. PostgreSQL halfvec HNSW reached
99.95% synthetic top-200 recall with M24. For a known boundary, seeking rather
than skipping 500k photos reduced the PostgreSQL median from 452 to 1.06 ms.
These are selection experiments, not end-to-end latency guarantees.

## Decision

- Require pgvector (0.8 or newer) on PostgreSQL 17. Store normalized CLIP
  output as `halfvec(1024)` and failures as NULL. The partial cosine HNSW
  index uses M=24, ef_construction=96. Keep the separate face engine unchanged.
- Apply library, source, exclusion, trash, hybrid and structured predicates in
  SQL before limiting results. Use exact distances for structured or place
  filters. For broad searches request 400 neighbors with iterative scans,
  sort the shortlist by distance then ID, and fall back to an exact query if
  the index cannot fill 200. Check the semantic revision again before returning.
  The API no longer caches embeddings or scans them in JavaScript.
- Use `(libraryId, timelineLocal, photoId)` and `(libraryId, createdAt, photoId)`
  indexes for forward and reverse seeks. Keep offset entry for month jumps.
  Return the total on entry, not on every scroll. Reapply permissions on
  each request. Aggregate month buckets in the database in the correct calendar.
- Store instants as `timestamptz`, camera wall time as `timestamp`, album dates
  as `date`, deletion task IDs as `uuid`, and paths as `text`.

## Alternatives considered

Full scans at every scale retain exact ranking but waste work for broad
searches. Applying filters only to a global top K can lose all matching rows.
Sharing cached totals across sessions risks stale authorization and counts.

## Consequences

The [schema change](../../../libs/db/prisma/changes/postgres-native.sql) requires downtime
and rebuilds derived semantic data. ANN results can differ from exhaustive
ranking, particularly around ties. Preserve the existing relevance thresholds
until validated against a labeled corpus. Monitor real NAS indexing throughput,
memory, search recall and latency. Cursors describe a live view, not a frozen
snapshot: refresh the initial window when the query or visibility changes.
