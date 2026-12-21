# Content sources

All operations apply to the current library, shown in Settings. A managed
source is permanently assigned at creation and cannot be removed or replaced
through this screen. Normal sources skip `.dayr-private` even when the entire
storage root is selected. See [storage](../storage.md) and [permissions](../libraries.cn.md).

Settings → Sources (also available on the current library card)
lists each configured root, its enabled switch,
last successful scan and actions to add an ignored subdirectory, scan or remove
the source. Folders overlapping another library's external sources are
browsable but cannot be added. Disabled sources still reserve their paths.
Ignored subdirectories appear as removable chips with struck-through
paths and no separate heading or count. Long paths wrap within the chips and directory picker, keeping actions
reachable. New roots are enabled and picked up by the worker unless automatic scanning is disabled.
Saving any configuration change refreshes affected views without queuing work.
Protect originals with read-only mounts or filesystem permissions.
[Moving originals](deletion.md) requires explicit confirmation by an administrator owner.
Reserve `.dayr-trash` at every depth, including case variants. Hide it from
browsing and reject it as a source, upload destination or new directory.

The scan timestamp records a successful reconciliation, not the last attempt.
A partial scan can import photos without advancing that timestamp. If it is
absent, show “No successful scan yet” rather than “Never scanned”.

## Storage locations and names

- A **storage location** (存储位置) is a deployment-allowed root. A **content
  source** is a folder added to the library. Label it **source** (源, or 照片源
  where context is unclear). Use **folder** (文件夹)
  for filesystem navigation, **save location** (保存位置) for uploads and
  **scan location** (扫描位置) for scans. Reserve technical terms for diagnostics.
- Use the last folder name in normal text. For namesakes add just enough
  ancestors to distinguish them, e.g. `camera › 2026` and `phone › 2026`.
  Compare storage locations with other locations and sources with all sources
  in the library, including disabled ones. Support POSIX, drive and UNC paths.
  These labels are not identifiers: never submit them in place of paths or IDs.
- Use the [display mapping](../storage.md#storage-and-library-boundaries) for
  names, tooltips, expanded paths and clipboard text. In Docker this shows the
  host path, not a container mount or the client computer's local path.
- Use these source names in settings, inclusion hints, uploads, duplicate
  groups and photo details. More can show/hide the full path inline or copy
  it. Ignored folders stay relative. Show both name and full path for removal
  and replacement. Duplicate selection, [batch confirmation](deletion.md),
  trash purge, deletion results and retry use the same short locations as
  photo details. Expand or copy the exact path on demand. For an unavailable
  source, distinguish the parent folders of the files being shown.
- In the picker, navigate back to locations (or the source for exclusions),
  any ancestor or the parent. Keep the current and parent names visible,
  folding older ancestors into an accessible menu on deep paths. Long names
  must not push controls off narrow screens.
- System administrators can create one child in a writable folder when
  adding a source. Open it immediately without saving the source. Cancelling
  leaves the folder on disk. Read-only folders stay selectable; explain why
  creation is disabled. Never offer creation while choosing exclusions.
- Pair each photo file name with the source name and relative folders, not a
  source number. Hover/focus shows the exact path without replacing text.
  Tap or click to expand it; copy includes the file name. Never reveal paths
  for unavailable or unauthorized locations.

## Scope

Roots cannot overlap, even when disabled. Select ignored directories with the
directory picker inside one source. Store paths relative to that root. Reject
the root itself, traversal, duplicates and overlapping exclusions. Ignore
entire subtrees, not string prefixes (`temp` does not match `temp-backup`).
There are no globs, individual file rules or separate display-only rules.

| Change | Immediately after saving | Next automatic or manual scan |
| --- | --- | --- |
| Disable | Hide indexed files; retain settings and index | Skip root |
| Enable | Restore eligible indexed files | Discover changes |
| Ignore directory | Hide indexed files; keep metadata, associations and previews | Do not enter subtree |
| Stop ignoring | Restore eligible indexed files | Discover changes |
| Remove source | Drop its file records and clean up non-trashed orphan photos only | No longer included |

None of these operations deletes originals. Restoring visibility is not a disk
refresh: new files and missing originals are reconciled only on a later scan.

## Visibility and work

ContentSource and its ContentSourceExclusion rows replace the JSON setting.
Each PhotoFile belongs to one source and records its relative path. Outside
[trash](deletion.md), a photo is visible if **any** copy belongs to an
enabled source outside its exclusions. There is no purge exclusion list.
Copies returned to normal directories can be scanned again.
Apply this at query time before pagination, search, counts and cover selection,
including albums, tags and people. Only serve eligible originals and previews.
For example, disabling one of two sources containing the same photo must not
hide the other copy or count the photo twice.

Reject uploads outside eligible directories. Metadata and face work must use
eligible files only. Scans skip excluded directories before enumeration.
Never treat ignored, disabled, inaccessible or unselected paths as missing.
Check source identity and configuration revision before processing and
reconciling work; stale work stops without destructive cleanup or automatic
resubmission. Retain the existing empty-scan confirmation safeguard.
