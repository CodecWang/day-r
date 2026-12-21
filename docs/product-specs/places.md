# Places

Browse by where a photo was taken. Places is part of Explore, not a new
top-level tab. It works independently of face recognition. The core flow is
Explore → map → area or location → photo viewer → same map.

## Phase 0 — location data

- Extract the raw EXIF latitude, longitude and both hemisphere references.
  Store signed decimal degrees, treating camera GPS as WGS84. Never rewrite
  the original. Validate GPS separately so invalid fractions or an incomplete
  coordinate pair do not prevent importing or refreshing other valid metadata.
  Missing data stays missing; do not infer a position from
  filenames, capture time, neighboring photos or the browser's location.
- After upgrading, run the [one-off GPS backfill](../../apps/worker/README.md#one-off-gps-backfill)
  per library if existing photos lack coordinates. This reads eligible
  originals, not thumbnails. It does not regenerate previews or replace
  existing or partial coordinate pairs. Review failures before retrying.
- Authenticated `GET /api/v1/map/points` returns `{total, points}`. `total`
  counts visible photos, not files. Each point has `photoId`, `lat`, `lng`
  and the caller's nullable `rating`. Apply the same library, source and trash
  rules as Photos. Sort by timeline descending then photo ID ascending.
  Reject missing pairs, coordinates outside ±90/±180 and the suspect pair
  `(0, 0)` for mapping. A single zero is valid. Show coverage on the full
  map, not below the Explore preview.
- One compact response supports coverage, bounds and area filtering without
  fetching every photo detail or calling the API on every pan. Phase 2 keeps
  the point index in browser memory. Measure transfer, memory and time to
  first pin on large libraries before introducing server-side spatial tiles.

## Phase 1 — private basemap and photo details

Load MapLibre GL JS only for maps. Do not prefetch the full map or its
settings from links on other pages. Load the viewer location panel only
when coordinates are displayed, and package management only for authorized
administrators. Explore with geotagged photos still loads its visible map
preview; an empty map does not need the renderer.
The bundled Natural Earth 1:110m country
outlines via [world-atlas](https://github.com/topojson/world-atlas) provide
an offline overview, **not** streets or city labels. Optional [local packages](#phase-45--map-packages)
add detail. Respect the app theme
and the viewer's local dark theme. If WebGL fails, show an error and keep
the coordinates and photo list available.

Details show selectable decimal degrees to four places with N/S and E/W.
Copy the original signed pair at full precision and show it if copying fails.
Only mappable photos link from a non-interactive preview to
`/explore/map?focus=<photoId>`. Resolve the ID against visible points; no
coordinates in URLs. An unavailable ID falls back to the library extent.

### Map source and consent

All members can choose a personal source in **Settings → Map**:

- Built-in overview always uses bundled outlines, even when a server package is active.
- Offline map (default) uses the server's active package or the built-in overview.
  Browsers can reuse a tile only after the server verifies access and the
  active package. The tile ETag includes the package digest and coordinates.
  Photo locations and map settings are not stored in the HTTP cache.
- Online map uses [OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/),
  [OpenTopoMap](https://opentopomap.org/about)
  or custom HTTPS XYZ tiles with attribution. These are interactive viewing
  services, not offline download sources. Respect provider terms and capacity.

Choosing an online option or typing an address does not activate it. Show the
host and explain that the provider sees the IP address and viewed areas. After
confirmation, all three views (Explore, details, full map) use the approved
template. Store the exact URL and credit in this browser for the current
account. Use the full map's toolbar link to switch back offline in Settings.
Keep provider attribution on the map without a persistent source switcher.
Select the new service and confirm it to change providers. Never enter private
keys. Switching back to an offline choice or signing out clears the approval.
Source changes apply to open tabs for the same account, including an open
photo details panel. The panel shows the active source separately from
attribution: an offline PMTiles archive may also credit OpenStreetMap.

### Custom online tiles

In **Settings → Map → Online map → Custom service**, enter an XYZ template
such as `https://tiles.example.org/{z}/{x}/{y}.png` and the provider's credit.

Use a browser-accessible HTTPS XYZ raster service (256 px, Web Mercator,
WGS84 positions, CORS enabled) with permission to display tiles and the
required attribution. Use a self-hosted service for private street detail.
The template is public to clients; never put a secret in it. Do not use
GCJ-02 or BD-09 tiles without a coordinate adapter.

Online tiles do not enable online geocoding.

## Phase 2 — interactive browsing

- Fit all points on entry, or center on the focused photo. Provide zoom and
  reset controls. Keep latitude clamping for Web Mercator display only.
- Cluster within a 60 px radius in the map worker. Use only visible thumbnail
  markers. Highest rating wins the cover; break ties by response order.
  Show counts on groups. Expand to the next split on click; if the group
  cannot split by zoom 18, show exactly its photos in timeline order.
- On completed map movement, replace the list with photos in the viewport.
  Use 60-item increments and lazy thumbnails. Clicking a single marker or
  list item opens the shared viewer. Previous/next stay within that list.
  Keep the map center, zoom and panel state unchanged. The expanded list
  follows the displayed photo, loading the required batch if needed. Return
  to that thumbnail on close. If the list is collapsed or the photo is no
  longer in the area, fade out in place without opening the list.
  Opening the location preview
  from this viewer closes it and recenters on the photo. Selecting the
  administrative name fits that city, even when the same target is already
  in the URL. Both actions retain the other filters and replace the current
  map entry rather than adding a second one to the navigation history.
- At 1024 px and up use a 320 px side list. Below that, a bottom list
  supports collapsed, partial and full height by drag or button activation.
  The wide toolbar count toggles between the side list and a full-width map.
  Selecting a cluster that cannot split reveals the list. Preserve the map
  center and zoom when switching layouts. The compact list handle retains
  its count and its own three height settings.
  Keep the Shell and map controls accessible. Distinguish empty results,
  pending data and failures with retry.

## Phase 3 — filters and restoration

Use the [gallery filter panel](filters.md) on the full map. `GET /map/points`
under `/api/v1` accepts the same date, rating, people, tag, camera and orientation
conditions plus an optional `albumId`. Both the visible-photo denominator and
the returned GPS points respect these conditions. The city collection further
restricts points in the browser. The filter panel counts mappable results,
not photos without GPS. Reset clears the album, city and gallery conditions.

Back returns to the originating collection or viewer, even after changing
filters. Direct visits fall back to Explore.

The URL holds filter conditions, including repeated tag and person IDs,
optional `city` and `focus`. Restore the last successful view on a bare
`/explore/map` visit. The shared `region` filter narrows photos by administrative
name on the server and can further restrict a city collection. Explicit links
override previous filters. Store center,
zoom and compact list height with the query in DayR's browser preferences,
not in the URL or on the server. Sign-out and account changes clear these
private preferences. The center may reveal a sensitive location on a shared
computer.

## Phase 4 — offline administrative boundaries

The API can resolve GPS into administrative names. This feature does **not**
add street tiles or street addresses. Without a dataset the map and filters
still work; there is no fallback to a nearby city or external service.

### Installation

1. Obtain a boundary dataset you have permission to use. Prepare a UTF-8
   GeoJSON `FeatureCollection` of valid, closed `Polygon` or `MultiPolygon`
   features in WGS84 **[longitude, latitude]** order. Split features crossing
   the antimeridian. Do not supply GCJ-02 coordinates. Each feature must
   carry **both** `province` and `city` strings and may carry `country` and
   `district`. For municipalities repeat the city name as the province.
   Include city polygons for fallback where district coverage is incomplete.
   Use the desired display language; DayR does not translate the source.
2. For example, if a WGS84 district file already contains the full hierarchy
   as `NAME_1`, `NAME_2`, `NAME_3`, inspect the fields for your region first,
   then adapt it with the following command. Rename fields as appropriate;
   DayR does not guess which administrative level corresponds to a city.

   ```sh
   jq '.features |= map(.properties |= {
     province: .NAME_1, city: .NAME_2, district: .NAME_3
   })' districts.geojson > places.geojson
   ```

3. In Settings → Map → Administrative boundaries, choose `places.geojson`, supply attribution and select
   **Upload and install**. The API activates the package without a restart.
4. Reload Explore and check a known photo in the covered region. No database
   migration or new photo scan is needed for photos with GPS.

The API builds a spatial index in memory on demand, then checks polygon
containment including holes. Edges count as inside; district polygons take
precedence, then source order breaks ties. Supply topologically valid data.
Use a regional subset on memory-constrained servers. Coordinates and EXIF
are never rewritten. Results are cached in process, not stored in PostgreSQL.

When configured, map responses set `placesEnabled` and matched points and
photo details include `place`. Explore groups by the country/province/city
label and shows the highest-rated, then newest cover. Search these collections
by city or province, or submit a place name (including district) in global
search. Global search checks matching names against visible GPS photos;
the same conditions apply to results, totals and timeline. For large libraries
this scan can cost more than ordinary filename search.

## Phase 4.5 — map packages

**Keep the core small.** Ship rendering and lookup code and the small world
outline plus a pinned list of package metadata, not regional archives,
administrative data or downloadable fonts. Starting DayR, opening Settings or browsing photos
never downloads a package. No automatic update checks against remote hosts.
The personal source preference is independent of server package management.

Settings → Map separates **Map source** (personal selection and one active
server basemap) from **Administrative boundaries** (multiple active boundary packages).
Only administrator owners see both tabs. Other members can still choose
their personal map source. Only the offline map
source displays the server's basemap. Active administrative boundaries apply
to all sources, including online maps and the built-in overview. Basemap
management appears when Offline map is selected or when opened directly
from Dashboard without changing the browser's preference. Switching sources
does not uninstall packages or cancel transfers. Each tab lists installed
packages and offers a searchable download picker. Selecting a download
reveals its version, size and host; installation still requires confirmation.
Import `.pmtiles` in Map source and `.geojson` in Administrative boundaries.
Follow the storage link to **Dashboard → Storage usage** for installed
sizes and free disk space; package management stays on the Map page.

Only a library owner who is also a system administrator can manage packages
at `/settings/map`. They are **server-wide**, not per library. Installed data
and its manifest live under `APP_DATA_ROOT/maps/` (Compose:
`DATA_DIR/appdata/maps/`, by default `./data/appdata/maps/`). Keep this
directory persistent and writable by the API. Use a single API writer.
Do not edit `installed.json` or the managed `package-*` files.

### Offline import

Choose a local file, check its type and size, enter the provider's required
credit, then explicitly upload and install. No catalog or external service
is needed. A local import streams through Web to the API; allow sufficient
request size and timeout on any reverse proxy. Keep the page open during
upload. DayR calculates SHA-256, validates the format and checks available
space. Verify the publisher's checksum independently before importing.

- `.geojson`: [administrative features](#installation). Multiple packs can
  coexist. District matches take priority, otherwise the first matching
  installed package wins. Use regional subsets: boundary indexes consume
  API memory. Only installed packages participate in location lookup.
- `.pmtiles`: PMTiles v3, uncompressed or gzip, with valid geographic bounds.
  PNG/JPEG/WebP/AVIF raster tiles are best for maps with labels baked in.
  MVT archives with OpenMapTiles/Protomaps-style `vector_layers` metadata
  have a basic local style for water, land use, parks, buildings, roads,
  waterways and boundaries, not provider-specific styling or text labels.
  No remote glyphs or sprites are fetched. Individual compressed and
  decompressed blocks are limited to 32 MiB. Use only trusted data.
- The first tile pack activates automatically. Choose **Use** to switch
  between installed tile packs. **Deactivate** returns all libraries using
  the server basemap to the built-in overview without uninstalling the pack.
  The overview is not an installed package. Only one archive
  is active at a time. Explore, photo details and the full map request its
  tiles from DayR, with the overview underneath. The archive itself is
  never transferred to the browser. Uninstalling the active pack returns
  to the overview; photos and coordinates are unaffected.

### Built-in downloads

With no `maps/catalog.json`, Settings → Map offers a searchable local list
of 373 downloads. No network request to a distributor is made until the
administrator confirms a specific package. A catalog refresh reads the
server list, not the upstream projects. Hosted assets can become unavailable;
checksums and versions do not silently change.
The download list identifies the sources for each tab and notes that the
built-in catalog updates with DayR releases. If an administrator supplied
`maps/catalog.json`, show that source instead. Package updates remain manual.

| Option           | Source and coverage                                                                                                                                                                                                                            |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Global relief    | [Natural Earth via map-jr](https://github.com/map-jr/natural-earth-tiles/releases/tag/v1.5.0), public domain, 19.2 MB, WebP z0–6. No street detail.                                                                                            |
| Mainland China   | [DeveloperYe regional extracts](https://github.com/DeveloperYe/china-offline-basemaps/tree/0d254cd8e87b2d7c4de055b1895e1248d942e285), 367 separate city/administrative areas, z0–15. Search by province, city, pinyin or six-digit code.       |
| Japan            | [Japan Alerts](https://github.com/JetPackRide/japan-alerts-basemap/releases/tag/basemap-2026-05-26), 1.73 GB z0–14; [Waylura](https://github.com/CevatAYDN/waylura-maps/releases/tag/v1.0.0) Tokyo and Kyoto extracts, 27.6 and 11.7 MB z0–14. |
| China boundaries | [geoBoundaries gbOpen](https://www.geoboundaries.org/), 41.8 MB, ADM1–3. Wikimedia Commons (public domain), NASG / Revolutionary GIS (PDDL 1.0), Lee Beryman / OpenStreetMap (ODbL 1.0).                                                       |
| Japan boundaries | geoBoundaries gbOpen, 8.66 MB, ADM1–2. OpenStreetMap / Wambacher (ODbL 1.0 and CC BY-SA 2.0).                                                                                                                                                  |

Vector basemaps use Protomaps extracts, © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
under ODbL 1.0. Waylura also credits ESA WorldCover (CC BY 4.0) and
Natural Earth. Only the pinned GitHub release URLs may follow a single
302 to `https://release-assets.githubusercontent.com`. Raw tile archives
are checked against the published SHA-256 values.

The built-in country packages use the pinned geoBoundaries snapshot in
[map-catalog.ts](../../apps/api/src/app/services/map-catalog.ts). DayR
concatenates the simplified GeoJSON responses in ADM order, checks each
byte length and the combined SHA-256, and records layer sizes for reopening.
It intersects each level independently at the photo coordinate, without
manual field conversion. Districts are optional; unmatched or unnamed
province/municipality pairs remain unassigned. The underlying surveys are
from 2017–2019; labels and levels do not always match today's hierarchy.
Some names are romanized, some Chinese second-level features are counties,
and simplified coastal edges can disagree. DayR supplements recognizable
names with local aliases, not street addresses. Standalone GeoJSON imports
still use the [documented property schema](#installation).

### Administrator download catalog

To **replace** the built-in options, place a UTF-8 JSON array at
`APP_DATA_ROOT/maps/catalog.json`. An explicit `[]` disables downloads;
remove the file to restore the built-in selection. This is a **local trusted allowlist**,
not a remote catalog URL. The browser cannot specify an arbitrary download
target. Protect this file like server configuration. Use only datasets
licensed for your intended use, with public, direct HTTPS URLs. No redirects,
credentials, query strings or fragments. URLs and credits appear in the UI.

Example shape only; replace the URL, byte count, checksum and credit:

```json
[
  {
    "id": "region-map",
    "name": "Regional map",
    "kind": "tiles",
    "version": "2026-12",
    "bytes": 12345678,
    "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
    "url": "https://maps.example.org/region.pmtiles",
    "attribution": "Required provider attribution"
  }
]
```

Use `tiles` or `boundaries`. IDs must be unique (`[a-z0-9-]`, 1–64
characters). Use the exact downloaded file size and lowercase SHA-256
(`wc -c < region.pmtiles` and `shasum -a 256 region.pmtiles` on macOS).
To publish an update, retain its ID and kind; replace the URL, version,
checksum and size. Refresh Settings → Map; no API restart is necessary.

Installing or updating requires confirmation of the exact source, size
and digest. Leave enough space for the full new file alongside the old
one. The API streams one package at a time to staging and verifies it
before replacing the active manifest. Download progress, cancellation
and retry live in Settings → Map. Downloads continue after leaving the
page but are not resumed after API restart. Staging files are cleaned up
on startup; the previous committed package remains available on failure.

## Acceptance

Verify signed GPS and no-GPS inputs, backfill without preview writes,
unauthorized and cross-library access, single-zero coordinates, deterministic
cluster covers, same-location browsing, reset, focus from details, and
viewer return. Check compact touch and desktop keyboard flows, no default
tile traffic, dark/light themes and reduced motion. Check repeated visits,
combined filters, reset, boundary holes, overlapping districts and cities,
and district search with and without installed data.
Check authorization, cancellation without download, stale catalog rejection,
failed updates retaining the installed version, local import, removal,
server-only tile reads and boundary cache invalidation without a restart.

## Later work

Phase 5: travel summaries, heatmaps and manual position corrections.
