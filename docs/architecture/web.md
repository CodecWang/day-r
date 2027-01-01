# Web architecture

DayR is one Next.js App Router application. Keep a feature in the app unless
another project needs it or an independent build boundary solves a measured
problem. The shared [DTO package](../../libs/dto/) owns wire contracts, not UI
state. See the [Web README](../../apps/web/README.md) for runtime configuration
and [component guidelines](../design/component-guidelines.md) for UI behavior.

## Where code belongs

Start at the narrowest owner. Move code when a second consumer needs the same
behavior, not just because its markup looks similar.

| Owner under [src](../../apps/web/src/) | Responsibility |
| --- | --- |
| `app/` | Routes, layouts, server handlers and code private to a route subtree. Pages compose queries, navigation and feature UI. |
| `components/<feature>/` | A workflow shared across routes, including its private hooks and CSS Modules. Keep a single shared component at the root until a group is useful. |
| `components/ui/` | Reusable primitives, interaction behavior and accessibility, not library or photo operations. |
| `hooks/` | React behavior used across features, including shared queries and browser lifecycle. |
| `lib/` | Transport, state and domain helpers independent of pages and UI components. Keep calculations independent of React where possible. |
| `i18n/` and `messages/` | Locale selection, types and [translated copy](../design/ui-writing.md). |

Routes can import shared components, hooks and libraries. Shared modules must
not import from `app/`. A feature can use UI primitives; primitives must not
import the feature. Prefer direct imports and `import type` for type-only
edges. Do not hide a cycle behind a barrel or dynamic import.

For example, [session](../../apps/web/src/components/session.tsx) and library
settings both use the [library API](../../apps/web/src/lib/api/libraries.ts) to create or
switch libraries. Membership management belongs to settings. Likewise,
[places](../../apps/web/src/components/places/places.tsx) loads the map on demand.
The map and its callers share the [thumbnail](../../apps/web/src/components/places/map-thumbnail.tsx)
and [map query types](../../apps/web/src/hooks/use-map-points.ts); the map
does not import its loader.

## State and requests

- Keep shareable filters and navigation in the URL. Preserve Back behavior,
  scroll position and focus when crossing a viewer or collection boundary.
- Keep transient UI state with the owning component. Use the [app store](../../apps/web/src/lib/store.ts)
  for cross-component state and preferences, not a second copy of query data.
  Decide separately whether new state persists and when to clear it on
  account or library changes. Never persist selection or an active viewer.
- TanStack Query owns remote data, pagination, retries and pending state.
  Keep query keys and fetch functions together. Include every input that
  changes the result and pass cancellation signals through to the request.
  Reuse query options when consumers differ only in when they fetch.
- Use the shared request path for library scope, error handling and response
  validation. Keep navigation, translations and notifications outside it.
  On a write, account for detail, filtered lists, aggregates and related
  resources. Narrow invalidation only with coverage for the affected views.
  Keep session changes responsible for clearing private caches.

### Store slices and persistence

Use one [Zustand store](../../apps/web/src/lib/store.ts) and subscribe to the
fields a component needs. The [slices](../../apps/web/src/lib/store/) own
display and map preferences, albums, selection and viewer state, recent searches,
and task notifications. Apply `persist` once at composition, not per slice.

- Keep the flat state and action names stable. Slices depend on the store's
  creator type only; they must not import the live store.
- [Persistence](../../apps/web/src/lib/store/persistence.ts) uses the same
  allowlist for writing and restoring data. Keep selection, viewer visibility
  and the current showcase slide in memory. Hydrate on the client.
- Account storage uses `day-r-preferences:<userId>`. Only the first account
  can inherit the unscoped legacy preferences. Do not use the previous
  account's state as the next account's defaults.
- Changing library or signing out clears private state across slices in one
  update. Restoring interface defaults is a different operation: it preserves
  language, recent searches, map settings and task notices.

### Request and query boundaries

- Import named operations directly from the relevant [API domain](../../apps/web/src/lib/api/).
  The [client](../../apps/web/src/lib/api/client.ts) owns HTTP, session events,
  library headers and query serialization. Domain functions own paths, payloads
  and response validation. Do not reassemble them into a single API object.
- [Shared query options](../../apps/web/src/lib/queries.ts) pair a cache key
  with its fetcher. Reuse the same key for optimistic updates and rollback.
  Keep visibility, polling, selection and refetch policy with the consumer.
  Distinct lifetimes can require distinct keys even for the same endpoint,
  such as semantic indexing status and the reset preview.
- Keep route-private requests and [query options](../../apps/web/src/app/settings/libraries/queries.ts)
  near the route. Keep labels and localized projections out of transport code.
- [Pagination](../../apps/web/src/lib/api/pagination.ts) preserves API order,
  merges repeated group titles and keeps the first occurrence of each ID across
  pages. Do not sort merged groups by date: a showcase can follow activation order.

### Refresh after a write

Choose the [invalidation policy](../../apps/web/src/lib/query-invalidation.ts)
at the mutation site. A confirmation dialog does not imply a library refresh.
Preserve deferred refreshes when a dialog must finish closing before its
trigger can disappear.

- Photo lists, timelines and maps declare their filter dependencies in query
  metadata. Mark new consumers too. A photo can enter a filtered result even
  if its ID is absent from the cached pages.
- Patch favorite markers on settled, unfiltered-by-favorite lists without
  advancing their freshness timestamp. Refresh favorite filters and counts.
  Ratings affect rating filters and map cover ranking. Tags affect tag counts,
  suggestions, keyword searches, tag scopes and untagged filters.
- Revalidate affected photo details after a write. Retrying a failed read must
  never replay the write. Keep optimistic rating rollback on write failure.
- Album presentation changes refresh album data, not gallery pages. Membership
  also affects that album’s gallery, timeline, filters, map, tags and statistics.
  Keep broad refreshes for changes to photo availability, such as trash and restore.

## Splitting and verifying changes

### Workflow ownership

- [PhotoGallery](../../apps/web/src/components/gallery/photo-gallery.tsx)
  composes the page. Its hooks coordinate filters, uploads, favorites and
  URL-backed viewer history. [PhotoList](../../apps/web/src/components/gallery/photo-list.tsx)
  owns the same-URL selection preview and scroll restoration; sections handle
  group layout and focus movement, and tiles own pointer and keyboard input.
- [PhotoViewer](../../apps/web/src/components/photo-viewer/photo-viewer.tsx)
  keeps the decoded frame and exit animation together. The requested photo
  may not yet be the displayed photo. Keep actions on the displayed ID, use
  the requested ID for loading and prefetch, and restore focus to the displayed
  tile. Navigation owns pagination and deletion fallback; the return hook
  measures the destination while the viewer exits.
- [SessionGate](../../apps/web/src/components/session.tsx) owns account and
  library transitions, not the [sign-in form](../../apps/web/src/components/auth/sign-in.tsx).
  The [shell](../../apps/web/src/components/shell/shell.tsx) owns providers and
  shared navigation state. The dock owns search transitions and focus; the
  search submission hook owns parsing and cancellation.
- [DirectoryPicker](../../apps/web/src/components/storage/directory-picker.tsx)
  coordinates the dialog steps, Back and focus return. Listing, browsing,
  folder creation and replacement confirmation share the same dialog, including
  when the picker is embedded in new-library setup.

### Refactoring checks

Split by an independently understandable responsibility, not a line limit.
Extract pure selection or pagination rules before extracting a hook. Keep
coupled animation, focus and cleanup steps under one lifecycle owner. Share
the algorithm only when the rules match: selected photos and pending album
membership changes are different limits even if the numbers coincide.
The [selection hook](../../apps/web/src/components/gallery/use-photo-selection.ts)
validates the next set before committing it or changing the range anchor.
The gallery owns scoped store state, trash owns its local selection and the
album picker compares its draft with the original memberships at save time.

Keep browser-only dependencies behind client boundaries. Preserve deliberate
lazy imports and avoid importing a heavy implementation from its own trigger.
For loading changes compare production route and chunk sizes using the
[quality gate](./quality-gate.md), not development bundle sizes.

Use focused [unit tests](../../apps/web/specs/) for contracts and pure rules.
Use [browser tests](../../apps/web-e2e/src/) for navigation, permissions,
keyboard, touch, responsive layout and focus. Follow the [validation commands](../../apps/web/README.md#validation).
Keep mechanical moves separate from behavior changes so regressions can be
isolated and reverted.
