# Web

Next.js App Router application using the existing Nx inferred targets. Run from
the workspace root:

```sh
pnpm install
pnpm exec nx dev web
```

See [Web architecture](../../docs/architecture/web.md) for module ownership,
dependency direction, state boundaries and refactoring checks.

## Production loading

The main and settings navigation links disable viewport prefetch so a single
visit does not download every visible destination. Gallery routes include
the viewer and selection toolbar so preview and keyboard actions are ready
immediately. Photo details, bulk attribute editing, filters, search suggestions,
album pickers and directory browsing load on demand. The 6,500-byte Turbopack
minimum chunk size trades more requests for less duplicated code across routes
and dynamic imports. Recheck it when moving shared query or mutation helpers.
Recheck both page loads and total output with the [quality gate](../../docs/architecture/quality-gate.md)
when changing these boundaries or upgrading Next.js. See the
[production loading benchmark](../../docs/architecture/benchmarks/2026-12-20-web-loading.md)
for the prefetch comparison, tradeoffs and regression checks.

## Development playgrounds

Open [Feedback Playground](http://localhost:1224/dev/feedback) in development
to exercise real empty states, delayed loading, progress, retries, alerts, toasts, field validation and
media errors without the API or worker. Theme, language and material use the
same browser preferences as DayR. The production route returns 404.

The development-only [navigation playground](http://localhost:1224/dev/navigation)
compares no shadow, shadows in both themes and dark-only shadows on the same
bar. Theme selection is shared with DayR; preview interactions stay local.
Compare the original navigation (A) with custom labels and center icons (B).
The [logo preview](http://localhost:1224/dev/navigation#logo) compares DayR
marks inspired by photo collections, AI, and the navigation ℝ lens, with wordmarks
and app icon sizes. The optional backdrop
only affects the large preview; downloaded SVGs are transparent.
Compare four [loading animations](http://localhost:1224/dev/navigation#logo-loading)
or select one to enlarge it. Previews respect reduced motion; SVG exports stay static.

The development-only [task card playground](http://localhost:1224/dev/tasks)
compares nine scan cards (A–I) with shared progress and playback controls.
D and F morph into dialogs; the others expand within their own column.
H and I initially show partial and failed results. Replay animates their
transitions to partial completion at 100% and failure at 42%.
The preview uses simulated history and never starts a scan.

## API connection

Browser requests use [domain modules](src/lib/api/) and a shared
[HTTP client](src/lib/api/client.ts). See the
[request and query boundaries](../../docs/architecture/web.md#request-and-query-boundaries)
before adding an endpoint or reusing a query.

Start the API and worker as described in the [root README](../../README.md).
The browser uses same-origin `/api/v1` requests. A server-side Route Handler
streams them to `API_ORIGIN`, or `http://127.0.0.1:${API_PORT}` when it is unset
(`API_PORT` defaults to `1225`). The target is read at runtime rather than baked
into rewrites, so changing deployment ports requires restarting, not rebuilding.
Requests, multipart uploads and thumbnail responses remain streamed; upstream
statuses are preserved and connection failures return a logged 502.
On first use, enter the one-time setup code and choose administrator credentials.
If the code is missing or expired, expand the setup code help. On the server,
run `docker compose exec api node apps/api/dist/setup.js` in the Compose directory
or `pnpm auth:setup` in the source checkout. The new code replaces the old one
and expires after 15 minutes. After setup, sign in with a
username and password. Sign out in Settings or open **Settings → Account** to
review your role and change your password. Choose a different password of
12–128 characters. Changing it signs you out on all devices, including this one.
The browser restores sessions using an HTTP-only cookie, not a token
stored in JavaScript. Use HTTPS in production. Forward `Origin`, cookies,
`Set-Cookie` and `X-DayR-Request` through any additional reverse proxy, and
never cache `/api/v1` responses in a shared cache. The Web proxy does not
cache upstream requests. It forwards `private, no-cache` only for GET responses
with an ETag and status 200 or 304. Other responses default to `private, no-store`.
Production also needs a running API/worker,
and reverse-proxy body-size/time limits appropriate for uploads (up to 10 files,
50 MiB each).

## Service ports

The Nx `dev` and `start` targets use a small Node launcher that runs the normal
Next.js CLI with `WEB_PORT`, default `1224`. API separately reads `API_PORT`,
default `1225`; a shared generic `PORT` does not override either project port.
Set these in the workspace-root `.env` for Nx, or in your process manager or
container environment:

```dotenv
WEB_PORT=1224
API_PORT=1225
```

For example, `WEB_PORT=18124` and `API_PORT=18125` move both services without
changing source code. Start API and Web in separate terminals, and restart both
after changing ports:

```sh
pnpm exec nx serve api
pnpm exec nx dev web
```

For production, build once with `pnpm exec nx build web`, then run
`pnpm exec nx start web`. Outside Nx, use
`node --env-file=.env apps/web/scripts/next.mjs start` from the workspace root,
or supply the variables directly in the deployment environment.
Direct `next dev` / `next start` bypass the project's launcher and retain Next's
own CLI defaults. Invalid or occupied project ports fail startup instead of
silently choosing a different port.

When API is in a separate container, set `API_ORIGIN=http://api:1225` using its
actual internal service name and port, and bind API with `HOST=0.0.0.0`.
An explicit `API_ORIGIN` overrides automatic `API_PORT` discovery. Docker host
port publishing is separate from the process's listening port: publish Web as
needed, but API need not be published to the host when Web can reach it over the
container network. Existing PostgreSQL/Redis connection ports are unchanged.

## Features

- Paginated photo timelines with date grouping, ordering, layout controls, selection,
  batch moves to trash, album membership management, and large-thumbnail viewing.
- **Photos → More actions → Trash** lets editors and owners restore photos.
  Trash never empties automatically. Owners can purge a selection or empty trash
  for managed originals; external originals require an administrator owner.
  One confirmation covers all eligible
  files. Photos and metadata are permanently removed only once no copies remain,
  including photos a scan has confirmed have no file locations. Read-only,
  paused, unavailable or failed copies stay in trash. Restore brings back only
  remaining copies. Wait for pending moves before restoring or purging again.
  Removing a photo from an album or deleting an album never trashes photos.
- Mount protected storage read-only. Owners can remove managed copies from
  photo details. External copies and the dashboard require an administrator owner.
  Remove only selected duplicates while
  retaining a usable copy. Confirmations wait for the operation, refresh
  the current view on success and show failures inline. Files move to `.dayr-trash`
  under each source, not the system trash. This does not free disk space.
  Use a file manager to recover files manually; this does not restore purged
  metadata. Review results and confirm retries under **Trash → More actions →
  File operation history**, including when trash is empty.
- Viewer URLs use `?photo=PHOTO_ID`, support reload/direct links, Escape and
  left/right arrows. Navigation covers currently loaded photos. The API exposes
  thumbnails, not original downloads.
- Viewer transitions use the loaded `md` thumbnail as the opening frame, then
  crossfade to a separately loaded and decoded `lg` image. Motion animates
  uniform image scale and crop masks between measured thumbnail bounds and the
  fitted viewport, including square crops and fit-mode letterboxing.
  Navigation retains the current image until the requested large image decodes,
  then slides/crossfades at most two frames. Rapid navigation commits the latest
  ready target rather than accumulating transitions. The requested URL may
  update while loading; metadata and destructive actions stay with the visible
  image, and those actions are disabled while a different target is pending.
  Adjacent images/metadata are prefetched; decoded-image queries are limited to
  the target, its neighbors and the displayed image, and removed on viewer exit.
  Closing returns to the current thumbnail (scrolling it into view if needed),
  restores focus and keeps the viewer mounted until the transition completes.
  Missing/unready targets fall back to a fade; direct links and reduced motion
  do not invent a thumbnail origin. Image failures expose an explicit retry.
- Paginated albums with year grouping, independent pins and featured covers,
  unique titles, optional dates and manual EXIF date suggestions, creation, editing,
  deletion, and cover selection/clearing. Choose photos in the library to add
  them to an existing or newly created album; uploads inside an album also
  attach to that album. Each group of three or more albums has one manual
  showcase; use arrows, swipe, or the left/right keys to switch featured
  albums. Every album remains in the chronological grid.
- Upload submission and SSE task updates with fallback polling, progress/counts, partial/failure
  states, and cache invalidation when a task finishes. Task IDs survive reloads;
  failed polling has an explicit retry. Dismiss finished/unavailable tasks.
- Content-source management with API-backed browsing within deployment storage
  roots. System administrators can create a folder in a writable directory
  while adding a source. The picker opens the new folder; cancelling source
  selection leaves it on disk. Add/remove sources with immediate persistence, including removing the
  last external source. Managed sources stay attached. Removing an external
  source keeps its originals but can remove orphaned photo metadata; queued scans
  are not cancelled. Scan one source or all sources with global task progress.
  [Source names](../../docs/product-specs/content-sources.md#storage-locations-and-names)
  distinguish same-named folders. More shows or copies the full path.
  Already-included child folders remain browsable but cannot be added.
  Choosing a parent of existing sources requires confirmation, then atomically
  replaces only the listed child sources, preserving unrelated sources and files.
- Chinese/English UI and light/dark/system themes.
- Capture details show shutter speed and aperture. Camera filters use shadcn
  dual-thumb sliders for ISO, shutter and aperture, with stops drawn from actual
  values in the library or current album independently of active filters.
  Shutter values run from shorter to longer exposure. Each slider has explicit
  unrestricted endpoint stops in addition to the actual numeric values, and
  applies filters after the interaction is committed. Returning both handles to
  the ends clears that range. Empty values show a message.
  A field header pairs the label on the left with the live range on the right,
  above the slider. The unrestricted range shows a single "Any"; the range
  updates during dragging and shows one value when the thumbs coincide, without
  redundant fixed endpoint captions.
  Date filtering retains calendar inputs.
- Settings > Tasks > Advanced maintenance includes capture metadata updates
  for older indexed photos. Metadata history appears on the left while expanded
  or during an active update; progress, failures
  and completion use the shared task bar. No previews or originals are rewritten.

## State and UI

Keep shared controls and cross-feature components in [components](src/components/).
Group related components and their dedicated CSS together:

- Browsing and editing: [gallery](src/components/gallery/), [photo viewer](src/components/photo-viewer/),
  [albums](src/components/albums/), [tags](src/components/tags/) and [search](src/components/search/).
- Explore: [people](src/components/people/) and [places](src/components/places/).
- Application controls: [shell](src/components/shell/), [authentication](src/components/auth/),
  [tasks](src/components/tasks/) and [storage](src/components/storage/).

Import feature modules directly so lazy boundaries stay explicit. Keep shared
styles such as the collection card at the root.

TanStack Query owns remote data, cancellation, pagination, mutation state and
task polling. Mutations are not retried automatically. Page boundary groups are
merged because the API groups after pagination. Photo galleries, album lists,
and the album picker automatically fetch the next page as their bottom sentinel
comes into view (with viewport prefetching). Loaded items remain visible if the
next page fails; automatic loading pauses until the user explicitly retries.

Use the [refresh policy](../../docs/architecture/web.md#refresh-after-a-write)
for mutations. For example, changing an album cover doesn't reload its photos,
and toggling a favorite updates existing tiles but rechecks lists filtered by
favorite status.

One [Zustand store](src/lib/store.ts) composes [feature slices](src/lib/store/).
It owns selection (scoped to the current album/library), display preferences,
language, recent searches and task notifications. Preferences persist in
localStorage. Signing out or reaching session expiry clears private data,
including saved searches and task notifications, but retains display settings.
`next-themes` owns theme persistence/system detection. See
[store slices and persistence](../../docs/architecture/web.md#store-slices-and-persistence)
before changing account storage or reset behavior.

The UI follows the reference app's active full-width layout: a compact sticky
header, translucent pill toolbars, a bottom floating navigation dock, square
album covers and a full-screen photo viewer with an optional metadata panel.
Only implemented destinations are shown; obsolete/placeholder navigation and
the old sidebar are not copied.

The [photo viewer](src/components/photo-viewer/) groups its component, image
transitions and CSS Module together. Shared theme, material and base styles stay
in `src/app/global.css`; `PhotoList` imports its third-party layout stylesheet
directly rather than through the global stylesheet. Follow the
[responsive design spec](../../docs/design/responsive-design.md) for layout
breakpoints, input capabilities, constrained heights and browser acceptance.

`react-photo-album` provides responsive justified rows, balanced columns and
masonry layouts without cropping. Columns balances the column heights; masonry
uses equal-width columns and places each next photo in the shortest column.
The existing fit/square modes use CSS Grid with square cells: fit contains the
whole image, while square crops it to fill the cell. The layout panel also offers
photo size, spacing and corner radius controls. Photo size sets the target row
height in rows mode and the approximate column width in columns/masonry modes;
column counts adapt to the container width. These settings persist in Zustand.
New profiles start with
ungrouped rows, 220px target height, 2px spacing and square corners; saved grouping
and sorting preferences are preserved. The sort/group panel and all selects,
sliders, menus and modal focus handling use shadcn/Radix primitives, not manual DOM
mutations or timer-based animations. Space toggles a focused photo's selection;
selecting any photo enters selection mode. The action toolbar offers selection
of all loaded photos and clearing the selection. Use More for select-all when
space is limited. Upload shows its label when the header has room and only
its icon on narrow screens. Group titles use localized calendar
dates without time-zone shifts; their circular checkboxes appear on header hover
or keyboard focus (always visible on compact screens, touch devices and when selected).

Top-right toolbars morph into their layout, sort/group, album and batch-action
panels, then return to the same toolbar on dismissal. Content-source addition
and removal explicitly morph from the Shell navigation surface, expanding
upward from the bottom center and returning on dismissal. Navigation content
is hidden and inert while expanded; focus returns to the initiating page
button (or the list heading if its row was removed).
`DialogContent` selects its origin with `morphFrom="toolbar" | "shell"`; other
dialogs retain normal presentation. Origins are cleared inside modal content
so nested confirmations do not take over the Shell again.
The viewer uses the same `ActionToolbar` and album/
confirmation dialogs, so its actions morph from its own top-right toolbar too.
Motion's shared-layout panels scale-correct their
contents so text and controls do not stretch. `LazyMotion` loads the
layout features asynchronously; use `motion/react-m` components under the existing
provider for future animations. `MotionConfig` respects reduced-motion preferences.
Radix still owns modal semantics, scroll locking, focus restoration and Escape;
dialogs outside a toolbar retain their existing placement, including nested dialogs.
Toolbar panels scroll internally when the viewport is too short for their controls.
Sticky page headers participate in layout measurement as Motion roots, keeping
toolbar backgrounds attached when gallery loading changes the document scroll
position, without changing query loading behavior or disabling panel morphs.
Bottom navigation items size to their labels rather than stretching to fill a
fixed-width dock.

Page headers stay transparent while scrolling; only the floating bars have a
surface. Appearance settings offer live preview cards for Frosted glass (the
default, translucent and blurred) and Solid (opaque, without blur). The material
preference persists on this device and applies consistently to navigation,
action, timeline and viewer bars, task pills and album overlay controls via `.glass`.
Dialogs, menus, selects, combobox popups, tooltips, timeline date previews,
toasts and side panels share the same fill, blur and border via `.material-surface`.
Morph dialogs add a persistent 1px outer ring; search uses a 2px focus ring.
Full-screen viewer image backdrops, modal scrims, ordinary content cards and form
controls and inline error cards retain their purpose-specific appearance.
Preview cards show both materials independently of the active choice.

The photo viewer always uses a local dark theme without changing the app's theme
preference. Its `PortalScope` keeps dialogs, menus, selects and tooltips inside
that theme, including nested album dialogs. The scope also reapplies the current
material tokens against the dark palette. Outside a scope, shared Radix portals
continue to use their default body container.
Browser UI hints are managed separately: a single pair of `theme-color` and
`color-scheme` meta tags and the root `color-scheme` follow the resolved app
theme, but stay dark for the viewer's entire mounted lifetime, including its
exit animation. On unmount they follow the latest app/system theme again.
This override is transient, never saved as a theme preference. Browsers decide
whether and how to apply these hints to their address bars and other chrome.

Tailwind CSS v4 uses its PostCSS plugin and CSS-first configuration.
shadcn/ui components live in `src/components/ui` with Radix primitives.
The core light/dark theme tokens and radius scale in `src/app/global.css`
follow the official [shadcn/ui Neutral defaults](https://ui.shadcn.com/docs/theming#default-theme-css).
Unused chart and sidebar tokens are omitted. Material surfaces, browser chrome
theme hints and keyboard focus outlines remain app-specific extensions.
No new Nx libraries or legacy reference-project structure are required.

## Internationalization

`next-intl` handles translations, ICU interpolation/plurals and date formatting.
Components use `useTranslations`, `useLocale` and `useFormatter` directly.
`NextIntlClientProvider` uses the language preference from Zustand, preserving
instant switching and localStorage persistence without changing existing URLs.
Without a saved preference, the root layout uses the runtime `DAYR_LANG` value
(`zh` or `en`), then the browser's `Accept-Language` priorities, then Chinese.
Only explicit choices are stored, not the detected default.
System events use the browser zone; [photo times and calendar dates](../../docs/product-specs/time.md)
retain their original calendar fields. This client-rendered app does not
need locale-prefixed routing.

Language catalogs live in `src/messages/{locale}.json`. Follow the
[UI writing guidelines](../../docs/design/ui-writing.md) for copy and punctuation.
To add a language:

1. Add its complete JSON catalog using `src/messages/en.json` as the template.
2. Register it in `src/i18n/config.ts` (locales, native display name and messages).

The settings selector is generated from that configuration. The `next-intl`
`AppConfig` augmentation in `src/i18n/types.d.ts` type-checks locale values and
message keys; catalogs must satisfy the English catalog's shape.

The current worker produces **BlurHash**, not ThumbHash. The web app decodes
those values with the npm `blurhash` package; there is no custom hash library.
Switching to `thumbhash` would also require a worker/data-contract migration.
Client responses are validated with shared `@day-r/dto` schemas.

## Validation

```sh
pnpm exec tsc -p apps/web/tsconfig.json --noEmit
pnpm exec nx run-many -t test,lint,build -p web
pnpm exec nx e2e web-e2e -- --project=chromium
```

Keep [unit tests](specs/) grouped by behavior. For example, run
`pnpm nx run web:test --args='specs/photo-search.spec.tsx specs/photo-filters.spec.tsx'`
for search and filter changes. Keep mock and store cleanup local to the suites
that change them.

Browser tests intercept the API with deterministic fixtures (no database or
Redis needed); they validate the frontend contract and workflows, not the live
backend. E2E uses port 3100 by default; override with `WEB_E2E_PORT`.

Browser specs are grouped by feature in [web-e2e/src](../web-e2e/src).
To run just the search scenarios, use
`pnpm exec nx e2e web-e2e -- --project=chromium search.spec.ts`.
Keep feature-specific helpers with their specs and shared fixtures, API mocks
and UI helpers in [support](../web-e2e/src/support). Call `mockApi(page)` per
test so each scenario starts with fresh data.

CI runs two workers per browser and captures screenshots on failure. Keep
pixel comparisons in the tests that assert them. Use reduced motion for
business flows, and exercise real transitions in dedicated motion tests.
Sample representative combinations of layouts, themes and input methods;
retain each distinct breakpoint and the full theme/material contrast matrix.
