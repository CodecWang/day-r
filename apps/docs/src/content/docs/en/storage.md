---
title: Libraries and storage
description: Separate private and family photos and choose where new libraries store originals.
---

If one drive holds both family trips and personal photos, decide **who should see each collection** before choosing folders.

| Term            | Meaning                                                      |
| --------------- | ------------------------------------------------------------ |
| Photo directory | A location made available to Dayℝ during installation        |
| Source          | A folder the library scans, such as “Family trips”           |
| Library         | Photos and albums accessible to a particular group of people |
| Album           | A collection within a library, such as “New Year”            |

## Create a personal library

1. Choose **Settings → Libraries → New library** and name it.
2. Select **Default source** for a separate folder. System administrators can also select existing folders.
3. Choose **Create and switch**. You start as the only member. Check the current library before uploading private photos.

Select the library name above Sources or Task center to switch. With one library or on a task detail page, only the name appears. Use parent names to distinguish folders with the same name. Administrators can check full paths in Manage sources.

## Use another drive for new libraries

System administrators can select a writable directory in **Libraries → Default storage location for new libraries**. If only one directory is writable and no default was set, Dayℝ uses it automatically. If it’s the only configured directory, **Libraries** marks it as **Default** without requiring any action.

**Changing the default only affects future libraries created with a default source.** Existing files won’t move. Uploads to an existing library won’t automatically switch drives either. The “Default source” badge identifies a dedicated folder, not its disk.

An offline, read-only or full default won’t trigger a switch to another drive. Restore the mount, free space or choose another location. With a read-only archive, [mount a separate writable disk](/en/docker-config/#folders). Renaming a library won’t rename its folder.

## Hide a folder temporarily

Under **Settings → Sources**, disable an external source or ignore a subfolder. The default source can’t be disabled or removed. Don’t manually rename or move folders inside `.dayr-private`.

Removing an external source leaves originals on disk, but photos with no remaining source disappear from the library and lose album links and cover assignments. Don’t remove a source just because a drive is temporarily disconnected.

External sources cannot overlap, even when disabled. If `/photos/Family` is taken, another library can use `/photos/Travel`, but not `/photos` or `/photos/Family/2026`. Direct transfers aren’t supported. Don’t remove and re-add a source to move it. Ordinary scans skip `.dayr-private` and `.dayr-trash`.

<a id="delete-library"></a>

## Delete a library

**This cannot be undone.** Wait for background tasks to finish. As the owner, open **More actions**, check photo, album and member counts and enter the library name to confirm. The index, albums, people, memberships and shares are removed. Accounts and external originals remain.

The entire managed folder, including unindexed files, moves to `.dayr-trash` on the same drive. If moving fails, deletion stops. Older retained folders aren’t moved retroactively. Disk trash doesn’t empty automatically or immediately free space. It isn’t a [backup](/en/backup/).

## Why do previews take less space than expected?

Identical files across libraries keep separate originals and records but can share previews and extracted metadata. Recompression or EXIF changes make files different. Albums, tags, people, AI indexes, ratings and date corrections remain independent. Previews are removed only after the last reference disappears, not when a photo enters trash. Owners with administrator access can see deduplicated totals on the dashboard. Only registered files count.
