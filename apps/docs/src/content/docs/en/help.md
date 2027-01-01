---
title: Troubleshooting
description: Resolve expired setup codes, missing photos, upload problems and accidental deletions.
---

<a id="setup"></a>

## My administrator setup code expired

For first-time setup, run this in the deployment folder on the server. The previous code stops working immediately. Use the new one within 15 minutes.

```sh
docker compose exec api node apps/api/dist/setup.js
```

For source installations run `pnpm auth:setup` from the repository root. Already created an administrator but forgot the password? Use [administrator recovery](/en/operations/#recovery). Don’t erase the database.

## My folder has photos but the library is empty

Check the current library and reset filters. Ask the administrator to check **Settings → Sources** for an enabled folder and ignored subfolders. [Start a scan](/en/import/) and [check Task center for failures](/en/import/#tasks). Previews may still be processing after a scan.

<a id="upload"></a>

## I can’t upload or select a destination

Viewers can’t upload. Editors and owners need an enabled, writable source. Ask the administrator to check the drive’s free space and whether it was mounted read-only. A name conflict alone doesn’t mean an upload failed.

<a id="shortcuts"></a>

## How do I restore default preferences?

Choose **Restore defaults** at the bottom of **Settings → Interface & preferences** and confirm. This resets appearance, photo layout and sorting, album grouping, browsing preferences and keyboard shortcuts only for your account in this browser. Your language, map source, history and photos stay unchanged.

## How do I see keyboard shortcuts?

On a computer, press `?` (usually `Shift` + `/`) in Dayℝ to see shortcuts for the current view. Press `Esc` to close help. For example, `F` opens filters in the gallery but toggles full screen in the photo viewer.

If `?` doesn’t work, click outside any text field and close open menus or dialogs. Then check **Settings → Interface & preferences → Keyboard → Enable keyboard shortcuts**. This is on by default. Turning it off disables app shortcuts, including key combinations, and hides their hints. Basic controls such as the arrow keys, Enter, Space and `Esc` still work. You can always click **Keyboard shortcuts** here to see the full list.

## My invitation expired

Each invitation works once and expires after seven days. If you already accepted, sign in and switch libraries. Otherwise, ask the owner for a new link. Album links have their own expiration dates and don’t grant membership.

<a id="trash"></a>

## Can I recover a photo?

Trash doesn’t empty automatically. Ask an editor or owner to open **Trash** in the original library, select the photo and restore it. If it was only removed from an album, find it in Photos and add it back.

:::caution
Before emptying trash, check the originals and copies listed. If files moved to disk trash, ask the administrator to show hidden files, find them by date in the source’s `.dayr-trash` folder, move them to a regular folder and rescan. Rescanning won’t restore albums. Disk trash never empties automatically. Permanently deleted photos require a [backup](/en/backup/).
:::
