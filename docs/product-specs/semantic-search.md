# Semantic search

Find visual content by description without changing the original or assigning
shared tags. This is an optional, per-library mode of [Search](search.md).
Enabling it adds [hybrid search](search.md#hybrid-results) to the shared
search field. Keyword search, autocomplete, people and maps remain available.

## Phase 1 — install and index

1. The [PostgreSQL snapshot](../../libs/db/README.md) includes the tables.
   pgvector is required. Existing phase-one PostgreSQL installs must
   [upgrade](../../libs/db/README.md#postgresql-upgrade) before starting the new services.
2. In Settings → AI models → Semantic understanding (`/settings/people`),
   a library owner with system administrator rights selects **Download and
   enable**. Only this explicit action contacts GitHub for
   RN50 v1 (up to 308 MB). Installation progress persists across navigation.
   Cancel prevents activation. On failure, repeat the download action.
3. Alternatively any owner can open **Offline setup** for links to the three
   [offline files](../../apps/worker/tools/README.md) and verify them locally.
   Detected installations offer direct activation. The API checks the hashes
   before activation; invalid files do not change settings. Allow a few seconds
   for the worker to pick up changes. Progress counts visible photos, not
   file copies. Results are partial until indexing finishes.

The worker reads small AVIF previews. Scans and uploads wake an independent
[Task center](task-center.md) job on completion and do not wait for CLIP.
The worker checks for active imports in the same library before starting
and between batches of 32. A five-second reconciliation also picks up newly
visible photos and missed signals. Completed work survives restarts. Moving a
copy, editing tags or a rating does not require re-encoding. Hidden sources,
excluded paths and trash are not searchable. Restore reuses an existing
vector. Permanent photo deletion removes the vector.

Pause stops new indexing after the current work is interrupted; existing
matches remain searchable. Resume continues. Repair missing previews or
model files before retrying. Disable retains the index but stops semantic
search. Confirm disabling in the dialog. Reset shows the current record count,
including failed and hidden photos, and requires typing `DELETE` exactly.
It disables the feature and removes this library's derived
vectors and failure records, not the shared model files. Re-enable to rebuild.

## Phase 2 — retrieval contract

Normalized RN50 vectors are stored as `halfvec(1024)` under a new model key.
PostgreSQL ranks by cosine distance using a partial HNSW index for broad
queries and exact scoring for structured filters. No separate service or
application vector cache is needed. See [ADR 0008](../architecture/decisions/0008-native-retrieval.md).

- Members read `GET /api/v1/semantic`. Owners use `PATCH /api/v1/semantic`
  with `{"action":"enable"}` (also `download` for administrator owners, `disable`, `pause`, `resume`, `retry`,
  `reset`). Both return `enabled`, `paused`, `total`, `indexed`, `failed`
  and `error` (`model`, `download`, `index` or null). Owners additionally see
  `installed` (file metadata check) and `records` (all index records). During installation
  `downloadBytes` counts verified local and received bytes. `disable` cancels.
- `GET /api/v1/photos?mode=semantic&q=dog&place=合肥&timelineFrom=2025-01-01&timelineTo=2025-12-31`
  accepts a description or structured conditions. Place is optional and requires installed
  [offline place data](places.md). Missing place matches never widen results.
  Other [filters](filters.md) apply before selecting up to 200 nearest photos.
  [Relevance cutoffs](../architecture/benchmarks/2026-12-19-semantic-relevance.md)
  can reject all candidates. `broaderTotal` counts the expanded set;
  `broader=true` opts into that set, including the strong matches.
  The list uses normal `skip`/`take`, with a single untitled group when
  nonempty. Total means ranked candidates, **not** confirmed matches.
  No chronological timeline or confidence percentages.
- Unavailable inference is an error, not a fallback to unfiltered photos.
  The search term goes to the local worker, never to a hosted model.
- `mode=hybrid` uses a single page across `metadata` and `visual` groups.
  Both `total` and `broaderTotal` include keyword results once. If inference
  is unavailable, `visualUnavailable: true` distinguishes partial results
  from a successful query with no visual hits.

## Phase 3 — review and organize

Submit a description such as “狗狗” or “a dog on grass”. [Local parsing](search.md#semantic-mode)
extracts date, place, named people and star ratings from one field before
text inference. For “去年在合肥的照片” there is no visual term: search visible
photos by metadata only, without requiring an embedding or applying the
200-photo limit. GPS is not inferred from the image. For visual searches,
choose **Show more possible matches** to relax relevance without changing
filters, or switch back to strong matches. The URL retains this choice.
Use the viewer to check matches, select the relevant photos, then press `T`
and **Add** `dog` to keep other [tags](ratings-and-tags.md).

Even an absent subject can produce results. Counts, negation, small objects
and complex relationships can be unreliable. No automatic writes. Similar
images, category suggestions and natural-language action planning are future
work, not commands understood by this mode.
