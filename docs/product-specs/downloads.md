# Photo downloads

## P0 — originals and selected photos

All current library members (including VIEWER) can download visible photos.
Downloads include the original bytes, including GPS, EXIF, color profiles and
animation. Never substitute a preview, transcode or modify a source. No trash,
foreign-library, disabled or excluded files. Resolve IDs in the current library
on every request, never accept a filesystem path. Check the opened file against
the indexed identity and try another matching copy in stable order if necessary.

- Viewer: **Download original** (`Shift+D`) follows **Add to album** when
  available and downloads the displayed photo. Selection previews omit this
  action and shortcut so the download target is unambiguous.
  Ignore shortcuts during text entry, transitions and modal interactions.
  Keep the viewer open. Keep the action reachable on narrow screens.
- Gallery, search, tag, person and album selection: **More → Download**
  keeps selection and scroll. There is no download shortcut in selection mode.
  One photo downloads directly; two or more produce one ZIP. No options dialog.
  Hand off to the browser's download manager, not a client-side Blob. Show
  preparation errors but never report that the browser saved a file.
- Limit a batch to 100 distinct photos and 1 GiB of total original bytes
  (inclusive). Single originals are not subject to the batch byte limit.
  Suggest smaller batches when exceeded. If some originals are unavailable,
  show the missing and available counts and require confirmation before saving
  the remainder. If none remain, report unavailability. Never silently skip
  a file after streaming starts: abort incomplete transfers.

## Names

Keep original basenames, including case and extension. No DayR prefix on
individual photos. Leave local collisions to the browser. Flatten ZIP entries,
remove unsafe path components and incompatible filename characters, and resolve
case-insensitive collisions in selection order with ` (2)`, ` (3)` before the
extension, including collisions with existing numbered names.

Use `DayR-Photos-YYYYMMDD-HHmmss.zip` in the user's local time, replacing
`Photos` with the sanitized album title for an album selection. Never include
search terms, people, server directories or user IDs. Browser Save As handles
custom naming.

## Delivery

- `GET /api/v1/photos/:photoId/download` serves an attachment with a UTF-8
  filename, private no-store caching, content length and single byte ranges
  for resume. Support HEAD for readiness checks.
- `POST /api/v1/downloads` accepts `photoIds`, optional `albumId` and the
  local `timestamp`. It returns `available`, `unavailable`, `totalBytes`,
  `filename`, `downloadId` and `expiresAt`. If only one file remains, serve
  that original after confirmation rather than a one-entry ZIP. Fetch via
  `GET /api/v1/downloads/:downloadId/file` with normal session checks.
  IDs are bound to user and library, expire after five minutes and do not
  survive API restarts. Recheck visibility and file identity on retrieval.
- Reject missing or invisible IDs with 404. A visible photo without a usable
  copy counts as unavailable; if no copies are usable return 404. Return 413
  for selections over either limit and 429 when at capacity (four active
  requests per user, 16 overall; 16 pending tickets per user, 256 overall).
- Stream ZIP entries sequentially without compression, temporary archives or
  whole-file buffering. Stop reading on disconnect. Bound concurrent work and
  pending preparations. ZIP64 is unnecessary within P0's size and entry limits.
- Verify exact bytes, duplicate names, unavailable copies, cross-library and
  expired access, limits, cancellation, keyboard and touch access.

## Planned, not in P0

- **P1:** Choose a specific copy from details. Download an entire album
  (`DayR-<album>.zip`) independently of loaded pages. Run large exports in
  the task center with ZIP64, progress, cancellation, retry, creator-only
  retrieval, space checks and cleanup after 24 hours.
- **P2:** Optional JPEG conversion, resizing, quality, metadata removal,
  custom archive names and folder layout. Keep originals the default.
