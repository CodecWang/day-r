# Content sources

Settings → Content sources lists each configured root, its enabled switch,
last successful scan and actions to add an ignored subdirectory, scan or remove
the source. Ignored subdirectories appear as removable chips with struck-through
paths and no separate heading or count. Long paths wrap within the chips and directory picker, keeping actions
reachable. New roots are enabled and picked up by the worker unless automatic scanning is disabled.
Saving any configuration change refreshes affected views without queuing work.
The administrator's **Allow file deletion** switch defaults off and is
independent of uploads and mount permissions. Changing it invalidates
previously confirmed source versions. It does not itself delete anything.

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
enabled source outside its exclusions. A purge exclusion follows content
across sources, independently of directory rules.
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
