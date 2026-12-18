# Deletion and trash

DayR indexes originals it does not necessarily own. Removing a photo from
the library and destroying a physical copy are separate decisions. Neither
a scan nor a change in mount permissions authorizes deletion.

## Phase 1: library lifecycle

| Action | Minimum library role | Result |
| --- | --- | --- |
| Remove from album | Editor | Remove that membership only. |
| Delete album | Editor | Remove the album, memberships and pins, never photos or files. |
| Move to trash | Editor | Hide the photo for **all** members; preserve metadata and files. |
| List trash / restore | Editor | Return the same photo, ratings, tags, faces and surviving album associations. |
| Purge from trash | Owner | Forget metadata and exclude this content from future scans in this library. |
| Delete disk copies | Owner **and** system administrator | Only explicitly selected, eligible files, as described below. |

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
selection, but no library edits. Selection replaces empty trash with restore
and purge (up to 1,000 photos). Keep clear selection, the count and restore
visible. When space is limited, move select-all and purge to More. Purge and
empty are owner-only. A selection with missing originals cannot be restored.
Only editors and owners can read `/photos/:photoId/thumbnails/trash`,
which uses an existing AVIF preview for a trashed photo with a visible source
in the current library. Unavailable originals show a placeholder and cannot
be restored. A preview failure alone must not prevent restoration.

`DELETE /photos` moves to trash, never unlinks. Keep the actor and timestamp.
Scans can refresh locations but cannot clear trash. Missing-file cleanup
and removing a source must retain trashed records even with zero files.
Report unavailability on restore rather than claiming recovery of a missing
original. An ordinary externally missing photo is not a user deletion.

On purge, atomically persist an exclusion keyed by **library and content
hash**, independent of photo and source lifetimes, before removing the
photo. A rename, new duplicate, remount or concurrent scan must not revive
it. New content at a reused path and the same bytes in another library are
independent. Explicit uploads must report conflicts, not undo deletion.

**Empty trash** is available to owners only when trash contains photos.
Confirm the total photo count, including unavailable originals. The default
removes metadata and excludes all confirmed photos without touching originals.
Administrator owners can explicitly opt into disk deletion for this operation;
show eligible and skipped file counts before confirmation. Closing the dialog
resets consent. A changed selection or changed disk eligibility requires a
fresh confirmation. Purge all batches in one transaction; never silently
truncate at the ordinary selection limit. Disk outcomes appear in history.

## Phase 2: explicit disk operations

Only a system administrator can opt a source into file deletion. Existing
and new sources default off. Upload permission is independent. Changing
policy advances the source revision. Preview each copy with its location
and eligibility. Permissions on the parent directory are advisory; actual
worker access can differ. Read-only copies never block library-only purge.

For one path, show the filename and short location without a selector. Offer separate library-only
and disk deletion actions, omitting disk deletion when blocked. For multiple
paths use unchecked checkboxes and disable blocked copies. Disk deletion uses
unlink, not the host desktop trash. Submit file IDs and source revisions, never
client paths. Reject stale, out-of-scope or ineligible selections. Purge
can include any eligible subset; keep unselected originals excluded.
Alternatively delete duplicates of a live photo without excluding it.
Never remove the last usable copy that way: use trash and purge instead.

Persist immutable per-file work and audit details in the same MySQL
transaction as the library change. Group rows by task ID. The worker can
resume pending work after restart without a second queue publish. Before
unlinking, recheck membership, admin status, source configuration, path
containment, exclusions, references, file identity and content. Refuse
ambiguous ownership, links and replacement files. Deploy only on trusted
mounts; do not enable deletion where other writers can swap paths during
the operation. Never recursively delete directories.

Report pending, deleted and failed copies separately. A disk failure does
not roll back a purge. Retry only explicitly reconfirmed failures against
the original snapshot. No automatic escalation to another copy or path.
Database and filesystem changes are not atomic; after a crash inspect
uncertain outcomes rather than assuming a missing mount means success.

## Acceptance scenarios

- Trash, scan and restore a photo in two albums: preserve its ID, rating,
  memberships and existing cover choice unless the cover was changed.
- Remove all sources, re-add and scan: trash and exclusions survive.
- Purge one writable and two read-only copies, selecting only the writable
  one: two originals remain, zero photos reappear on scan.
- Revoke permissions, move a source or replace a file before execution:
  do not unlink the new target. Surface an actionable failure.
- Simultaneous duplicate cleanups cannot remove the final usable file.
- A viewer cannot list trash; an editor cannot purge; a non-admin owner
  can purge but cannot schedule filesystem work.

## Dashboard and duplicate files

Settings → Dashboard retains photo and album totals. Administrator owners
also see indexed original file count and size, extra copies, redundant bytes
and estimated savings. Hide duplicate metrics and the management link when
there are no extra copies. Group by the library's content identity, not visual
similarity or filenames. Count only enabled, non-excluded paths not marked
missing, outside trash. A group of N copies contributes N − 1 extras. Count
original bytes once per path; no previews, filesystem block accounting or
deduplication savings are assumed. Unknown sizes contribute no bytes.

Estimate removable copies as the lesser of deletion-enabled copies on
writable roots and the number of fingerprinted copies minus one (minimum
zero). Individual permissions, links, file changes and mount state can
reduce actual savings. Opening the dashboard does not hash originals.

Manage duplicate files shows largest redundant groups first. Filtering by
source keeps other visible copies of matching photos in view. Selection
starts empty, is scoped to the current page and clears on navigation.
Use checkboxes alone to show selection and lock the last unselected copy per
photo until another is deselected. In both the dashboard and viewer, show
[short location](content-sources.md#storage-locations-and-names) › filename
on one line per duplicate choice. Put blocking reasons below the line.
Inspecting or copying a path must not change selection. If a source cannot be
matched, use the shortest distinguishing parent folder. The batch confirmation
summarizes the file count, estimated savings and irreversible action and lists
only selected files. In confirmations, purge, history and retries, show short
locations by default and let users inspect and copy the full path on demand.
Never preselect or delete every copy of a photo. The same
worker checks and per-file result history apply as in the viewer.

## Later work (phase 3)

No automatic expiry in phases 1–2. Future retention defaults to 30 days
with a never-expire option and **never** unlinks originals. Exclusion
management, explicit re-import, album trash and delegated storage roles
are separate follow-ups.
