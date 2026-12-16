# 0004. Cache versioned previews privately and revalidate with ETags

Status: Superseded in part by [Phase 2 authentication](../../product-specs/libraries.md).
The historical freshness window below no longer applies. All direct API
previews revalidate; the Web proxy disables storage. See [current policy](../../storage.md#preview-http-caching).

## Context

Browsing and fullscreen viewing serve generated AVIF files, not originals.
Before this change the API sent `private, no-cache` without validators:
a request reaching the server normally required a complete transfer.
The following caches have different lifetimes and responsibilities:

| Layer | Policy |
| --- | --- |
| Worker | Persist generated tiers on disk. Disable Sharp's operation cache because an original can change in place. |
| API | Query currently visible photos before serving a tier. No Redis or in-process cache of image bytes. |
| Next.js proxy | Fetch upstream with `no-store`; forward browser validators, status and response cache headers. No shared image cache or transcoding. |
| React Query | Default query freshness is 30 seconds, with explicit invalidation on library changes. This does not control HTTP freshness. |
| Viewer | Cache decoded images by photo, tier and version with infinite freshness and 30-second inactive GC. Keep current/adjacent frames during navigation and remove viewer entries on exit. |

## Decision

Only advertise and serve AVIF previews. Keep original import formats independent.
The worker embeds the first 16 hex characters of SHA-256 of the encoded bytes
in the filename. The API's existing opaque `version` is the first 16 hex
characters of SHA-256 **of the stored relative path**, not the file digest.
Use the same version function in metadata and response validation.

| Request to the thumbnail endpoint | Cache-Control | Validator |
| --- | --- | --- |
| Current content-addressed AVIF and matching `v` | `private, max-age=86400, immutable` | Strong quoted version |
| Missing or mismatched `v` on a content-addressed AVIF | `private, no-cache` | Current strong ETag |
| AVIF without a content-addressed name | `private, no-cache` | Weak ETag including version, byte size, modification and change timestamps |
| API error, including an invisible or missing photo | `no-store` | None |

`v` is a cache key, not a selector for historical bytes. A stale URL can
return the current image but must not pin it under that URL. The gallery,
album covers and viewer use versioned URLs. Face avatars request unversioned
`md` or `sm`, so revalidate rather than assuming immutability.

For requests reaching the API, check visibility, resolve the current record
and verify the file path inside managed storage before comparing `If-None-Match`.
Use weak comparison for GET/HEAD, including lists and `*`. A match returns
304 with the same ETag and cache policy and no image stream. A miss returns
the current representation. The versioned path must never be reused for
different bytes. Regenerate managed assets instead of editing them in place.

## Alternatives considered

- Revalidate on every access: stronger revocation semantics, but every repeat
  view needs a round trip and a visibility query.
- Public or year-long caching: unsuitable for private libraries and shared
  devices. Do not override the private policy in a reverse proxy.
- Redis or another memory cache for image bytes: duplicates managed files and
  operating-system caching without measurements demonstrating a bottleneck.

## Consequences

A fresh browser hit can skip the proxy, database and filesystem entirely.
A 304 saves transfer and streaming, not the visibility query. Browsers may
evict entries earlier; no hit rate or speedup is guaranteed. The 24-hour
freshness window is not secure deletion: already cached URLs may still be
displayed after source removal, exclusion or deletion. Reconsider this
window and cache partitioning before introducing per-user access controls
or requiring immediate revocation. Metadata, task and SSE policies are unchanged.

The [paired HTTP benchmark](../benchmarks/2026-12-15-preview-http-cache.md)
found no meaningful first-load change. Repeating 119 fresh preview requests
eliminated all API traffic; forcing validation returned 119 bodyless 304s.
Measure visibility-query latency separately before adding server-side caches.
Consider versioned avatar candidates
if unversioned avatar traffic is significant. See [deployment notes](../../storage.md#preview-http-caching).
