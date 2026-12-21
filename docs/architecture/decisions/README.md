# Architecture Decision Records

ADRs explain accepted architectural choices, their historical context,
alternatives, and consequences. They are not a continuously updated description
of the application; operational details belong in the relevant implementation
documentation.

No existing ADR template or numbering convention was found when this index was
created. Records use sequential four-digit numbers and include Context,
Decision, Alternatives Considered, and Consequences.

| ADR | Decision | Status | Date |
| --- | --- | --- | --- |
| [0001](./0001-use-avif-for-photo-previews.md) | Use AVIF for photo previews | Accepted | 2026-12-11 |
| [0002](./0002-use-four-photo-preview-size-tiers.md) | Use four photo-preview size tiers | Accepted | 2026-12-11 |
| [0003](./0003-local-face-index.md) | Keep face recognition in the local worker | Accepted | 2026-12-14 |
| [0004](./0004-private-preview-cache.md) | Cache versioned previews privately and revalidate with ETags | Accepted | 2026-12-15 |
| [0005](./0005-local-semantic-search.md) | Index previews locally for opt-in semantic search | Accepted | 2026-12-19 |
| [0006](./0006-media-decoders.md) | Keep images in Sharp and isolate HEIC decoding | Accepted | 2026-12-20 |
| [0007](./0007-postgresql.md) | Use PostgreSQL for the DayR database | Accepted | 2026-12-20 |
| [0008](./0008-native-retrieval.md) | Rank images and page galleries in PostgreSQL | Accepted | 2026-12-20 |
| [0009](./0009-preview-cpu.md) | Reduce preview encoding CPU cost | Accepted | 2026-12-21 |

## Supporting evidence

Keep the measurements needed to understand a decision in its ADR. Put detailed
results, methodology, environment, and limitations in a dated benchmark report,
and link the ADR to that report. A later benchmark does not silently change an
accepted decision.

- [2026-12-11: Photo-preview compression benchmark](../benchmarks/2026-12-11-photo-preview-compression.md)
- [2026-12-15: Incremental ingestion and time to browse](../benchmarks/2026-12-15-ingestion.md)
- [2026-12-15: Preview HTTP caching before and after ADR 0004](../benchmarks/2026-12-15-preview-http-cache.md)
- [2026-12-19: CLIP model and index pilot](../benchmarks/2026-12-19-clip.md)
- [2026-12-19: Semantic relevance, empty results and scan timing](../benchmarks/2026-12-19-semantic-relevance.md)
- [2026-12-20: Database selection, relational queries and vector retrieval](../benchmarks/2026-12-20-database.md)
- [2026-12-21: Preview encoding CPU, size and quality](../benchmarks/2026-12-21-preview-encoding.md)
