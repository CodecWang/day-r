# Deletion and trash

DayR indexes originals it does not necessarily own. Moving to application
trash is reversible. Purging moves the files first and only then forgets the photo.
Neither a scan nor a change in mount permissions authorizes a move.

## Phase 1: library lifecycle

| Action | Minimum library role | Result |
| --- | --- | --- |
| Remove from album | Editor | Remove that membership only. |
| Delete album | Editor | Remove the album, memberships and pins, never photos or files. |
| Move to trash | Editor | Hide the photo for **all** members; preserve metadata and files. |
| List trash / restore | Editor | Return the same photo, ratings, tags, faces and surviving album associations. |
| Purge or empty trash | Owner; system administrator also required for external originals | Move all eligible originals to their sources' `.dayr-trash`. Keep incomplete photos in trash. |
| Delete duplicate files | Owner; system administrator also required for external originals | Move selected copies of a live photo, retaining a usable copy. |

Viewer ratings and pins confer no deletion rights. Trash is library-wide,
not a personal hidden list. Editors and owners open Trash from Photos →
More actions outside selection mode, even when the gallery is empty. Show
the count only when nonzero. The standalone `/trash` page returns to Photos;
old `/settings/trash` links redirect to `/trash`. Ordinary photo queries, media URLs, searches,
counts, face and preview work exclude trash. Covers fall back to a visible
photo without overwriting the saved choice. Purge clears cover references.
Deleting an album while a photo is trashed must not recreate it on restore.

Trash uses the album picker's selection mode in a compact, ungrouped square grid,
newest trashed first. Keep the grid free of captions and omit photo details in the viewer.
The preview button opens the selection-mode viewer with navigation, zoom and
selection, but no library edits. Closing returns to the displayed available
photo and focuses its preview control. Selection replaces empty trash with restore
and purge. Apply the [gallery selection limit](gallery.md#selection-preview)
before changing the selection, including in preview. Keep clear selection, the count and restore
visible. When space is limited, move select-all and purge to More. Purge and
empty are shown to owners of managed libraries and administrator owners. A selection with unavailable originals cannot be restored.
Only editors and owners can read `/photos/:photoId/thumbnails/trash`,
which uses an existing AVIF poster or GIF/WebP animation for a trashed photo with a visible source
in the current library. Unavailable originals show a placeholder and cannot
be restored. Use the placeholder icon and an accessible description rather
than a selection warning. A preview failure alone must not prevent restoration.

`DELETE /photos` moves to trash, never unlinks. Keep the actor and timestamp.
Scans can refresh locations but cannot clear trash. Missing-file cleanup
and removing a source must retain trashed records even with zero files.
Report unavailability on restore rather than claiming recovery of a missing
original. An ordinary externally missing photo is not a user deletion.

**Empty trash** requires typing `DELETE` in the preview dialog. Purging only
selected photos keeps the ordinary confirmation. Both use the same file
handling rules. Explain `.dayr-trash`
and manual recovery on the page. Keep single-original confirmations short;
only discuss copies when a photo has multiple files. Explain skipped
photos and missing-original cleanup when applicable. Confirmation
authorizes every eligible move, not a metadata-only deletion or a choice of
copies. A changed selection, source revision or changed eligibility requires
a new preview. Enqueue all batches atomically, without applying the selection
limit to Empty trash. Reject overlapping purges or restores while work is pending.

Only detach a file after a verified move. Keep the photo, metadata and
remaining paths in trash if any file is blocked, offline, read-only, newly
discovered or fails to move. Restore then exposes only remaining copies;
already moved files stay in `.dayr-trash`. After the last file moves,
clear covers and purge metadata. A confirmed purge can directly remove a
record with no managed paths, such as after scan reconciliation or explicit
source removal. Purge also checks indexed originals directly, without a scan.
If only the file is missing (`ENOENT`), both preview and confirmation must
verify an enabled, allowed path, readable source and accessible parent with
unchanged directory identities. Detach only those missing references in the
confirmation transaction. A missing parent, offline source, permission error
or changed file is not proof of absence. No disk job is needed if all copies
are confirmed missing.

There is no library-wide or per-path exclusion table. Scans preserve trash
state while a record survives. Once purged, re-uploading or returning a file
to a scanned location can import it as new.

## Phase 2: explicit disk operations

An owner without system administrator rights may move originals only from
the exact managed source assigned to the current library. Show paths relative
to that source in the viewer's deletion dialog and file operation history.
Never include external paths in those previews or history for such an owner.
An external source requires both library ownership and system administrator
rights, even if another copy of the same photo is managed. Only enabled sources outside ignored directories are eligible.
For selected or whole-trash purges, count unauthorized copies as skipped without
probing their paths or detaching missing references. Keep affected photos in
trash. Reject an entire explicit duplicate deletion or retry batch if any
target is unauthorized. Recheck the original source, file ID and path on retry.
Mount protected directories read-only. Preview each copy with its location
and eligibility. Permissions on the parent directory are advisory; actual
worker access can differ. Do not offer purge when every file is blocked
and no orphaned records can be cleared. Only duplicate management offers
checkboxes. Submit file IDs and source revisions, never client paths.
Reject stale, out-of-scope or ineligible selections.
Never remove the last usable copy that way: use trash and purge instead.

Use `<source>/.dayr-trash/<UTC date>/<task ID>/<job ID>/<relative path>`.
The hidden folder is a filesystem safeguard, not another DayR trash page.
Do not overwrite files, copy across mounts, fall back to unlink or
automatically clean this directory.
Moving an original back manually and scanning imports its content, not
the purged ratings, tags, album links or ID. Moving a duplicate back can
reattach it to the surviving photo. Moving files does not free disk space.

Persist immutable per-file work and audit details in the same PostgreSQL
transaction as the library change. Group rows by task ID. The worker can
resume pending work after restart without a second queue publish. Before
moving, recheck membership, admin status, source configuration, path
containment, exclusions, references, file identity and content. Refuse
ambiguous ownership, links and replacement files. Deploy only on trusted
mounts; keep directories read-only where other writers can swap paths during
the operation. Never recursively delete directories.

Open file operation history from Trash → More actions, even when trash is
empty. Load history only when opened, in a compact scrollable list with
per-file retries. Show 30 records initially and reveal more on demand.
Use deletion wording in the viewer and dashboard. Explain the hidden folder
and manual recovery only in a small footnote below the trash grid, marked
with an asterisk in the retention message. While processing, keep the
confirmation button busy and prevent duplicate submissions. On success,
close the confirmation and refresh the current view. Report failures inline,
without opening history. If the outcome cannot be verified, direct the user
to history instead of submitting the operation again.
Report pending, moved and failed copies separately; legacy `deleted`
records describe historical irreversible operations. A disk failure does
not roll back successful moves of other files. Retry only explicitly reconfirmed failures against
the original snapshot. No automatic escalation to another copy or path.
Database and filesystem changes are not atomic; after a crash inspect
uncertain outcomes rather than assuming a missing mount means success.

## Acceptance scenarios

- Trash, scan and restore a photo in two albums: preserve its ID, rating,
  memberships and existing cover choice unless the cover was changed.
- Remove all sources, re-add and scan before purging: trash state survives.
- Purge one writable and two read-only copies: two originals remain in place,
  one moves, and the photo stays in trash with its metadata.
- Revoke permissions, move a source or replace a file before execution:
  do not move the new target. Surface an actionable failure.
- Simultaneous duplicate cleanups cannot remove the final usable file.
- A viewer cannot list trash. Editors cannot purge, even as administrators.
- A managed-library owner without administrator rights can purge managed
  originals but cannot move external copies, including via retry or empty trash.

## Dashboard and duplicate files

Settings → Dashboard retains photo and album totals. Administrator owners
also see indexed original file count and size, extra copies, redundant bytes
and estimated movable bytes. Hide duplicate metrics and the management link when
there are no extra copies. Group by the library's content identity, not visual
similarity or filenames. Count only enabled, non-excluded paths not marked
missing, outside trash. A group of N copies contributes N − 1 extras. Count
original bytes once per path; no previews, filesystem block accounting or
deduplication savings are assumed. Unknown sizes contribute no bytes.

The same administrator-owner summary (`GET /api/v1/storage/summary`) reports
indexed previews separately from original `bytes`. `previews.libraryLogicalBytes`
counts each retained preview reference in the current library, including Trash,
regardless of the number of original copies. `installationLogicalBytes` counts
those references across all libraries. `installationIndexedBytes` counts each
distinct preview path once, using its largest indexed size if records disagree.
`installationSavedBytes` is the installation-wide logical size minus that indexed
size. These are overlapping views, not additive totals or measured disk usage.
Only aggregate preview sizes are returned, never paths, hashes or other library
breakdowns.

Estimate removable copies as the lesser of fingerprinted copies on
writable roots and the number of fingerprinted copies minus one (minimum
zero). Individual permissions, links, file changes and mount state can
reduce the movable total. Opening the dashboard does not hash originals.

Manage duplicate files shows all visible copies across sources, largest
redundant groups first. Selection
starts empty, is scoped to the current page and clears on navigation.
Use checkboxes alone to show selection and lock the last unselected copy per
photo until another is deselected. In both the dashboard and viewer, show
[short location](content-sources.md#storage-locations-and-names) › filename
on one line per duplicate choice. Put blocking reasons below the line.
Inspecting or copying a path must not change selection. If a source cannot be
matched, use the shortest distinguishing parent folder. The batch confirmation
summarizes the file count and total size and lists
only selected files. In confirmations, purge, history and retries, show short
locations by default and let users inspect and copy the full displayed path on demand.
Never preselect or delete every copy of a photo. The same
worker safety checks apply as in the viewer.

## Later work (phase 3)

No automatic expiry. Album trash and delegated storage roles are separate follow-ups.
