# Gallery and viewer

Photos, album, tag and person details, and [search results](search.md) share the gallery. Back on a detail page skips its viewer entries and returns to the source. Direct links fall back to Albums, tag management or Explore, respectively. Users can change the layout, sorting and date grouping, and select photos individually or by group. An empty gallery hides date grouping and disables layout and sorting, but keeps [filters](filters.md) available.

- **Favorites:** All members can use the heart in the viewer to save a photo privately, independently of ratings and tags. Thumbnails do not display favorite status or controls. Open Photos → More → Favorites to browse favorites in the current library. Resetting filters stays within Favorites.
- **Date groups:** Consecutive groups share a row when their photos and headings fit. Keep each date, count and group selection separate. Wrap whole groups in chronological display order as space narrows.
- **Group counts:** Show `12 loaded` while an adjacent unloaded page could extend a group, including the first group after a timeline jump. Once complete, show only `12`. Group selection applies only to loaded photos.
- **Shared-row navigation:** Jumping to a group's first row aligns its heading below the header where space permits. Keep the chosen timeline position even when adjacent groups share the same vertical position. On manual scrolling use the leftmost date of the leading shared row. Later rows in large groups and ungrouped views retain photo-level positioning.
- **Timeline:** When the gallery scrolls or has more pages and date anchors are available, use the right-hand timeline to jump to a date. Loading earlier photos preserves the visible position. A group spanning pages has only one heading.
- **Pagination:** Seek from the last or first visible page boundary during continuous browsing. Use offsets for random month jumps and bounded relevance lists. Reuse the initial window count while scrolling; refresh it with the gallery instead of counting every page.
- **Viewer:** Clicking a photo opens a linkable preview. Left and right arrow keys navigate. Moving the pointer near an edge reveals the corresponding arrow unless the viewer is at that end. Click anywhere in the edge zone to navigate; when zoomed or using touch, use the arrow itself. `Esc` closes details before exiting the viewer.
- **Details preference:** At 1024px and above, remember the user's last explicit sidebar choice locally across viewer sessions and reloads. Opening details to edit tags does not opt in. Narrow viewers start with the sheet closed and do not overwrite the desktop preference. Trash previews never show details.
- **Move to trash:** After a successful move, show the next photo in the
  current gallery order, including across page boundaries. At the end, show
  the preceding photo. Close only when there is no neighbor. Do not request
  the removed photo again or show a missing photo alert. Failed moves leave
  the current photo open; genuine errors still surface.
- **Fullscreen and zoom:** `F` toggles browser fullscreen without changing the fit mode. Pinch on the photo with a trackpad to zoom around the pointer from fit to 5× fit. Drag or scroll with two fingers to pan. From fit, `Z` shows the largest available preview at one CSS pixel per preview pixel, not the original file. From 1:1 or any trackpad zoom, `Z` restores fit and centers the photo. Pinching back to fit or navigating to another photo also resets zoom. See [keyboard shortcuts](keyboard-shortcuts.md).
- **Details:** Inspect filenames, storage locations, file size, original dimensions, capture metadata and visible [people](people.md). Edit [ratings and tags](ratings-and-tags.md). Each file copy has its own filename and [source-relative location](content-sources.md#storage-locations-and-names). Expand the list for more than three copies. Hover, focus or activate a location to see the full path; copying includes the filename.

Use [Add to album](album-picker.md#add-to-album) from the gallery or viewer to choose a destination. Inside an [album](albums.md), select one photo to set its cover or use [Add photos](album-picker.md#add-photos) to add and remove members together.

## Animated photos

Mark photos with a generated animation in the grid, but show only static posters
there and when preloading neighbors. Play the [GIF or WebP](media.md) in the active viewer only.
With reduced motion, wait for an explicit play action. Stop returns to the
poster; play starts again. Navigation and closing remove the animation.
Keep the still visible and offer retry if playback cannot load.

## Selection preview

Press `X` in a non-empty gallery to start with no photos selected and keep
selection mode active until dismissed, even after deselecting the last photo.
Actions that need photos are disabled at zero. `Ctrl+A` or `Cmd+A` selects
loaded photos in selection mode. `Esc` exits.

In selection mode only, let users scroll the last row above the Shell dock
with the same gap as between the toolbar and the first ungrouped row.
Entering selection mode does not scroll the gallery automatically.

In selection mode, the photo and top-left control toggle selection. The bottom-right
preview action opens the same viewer without changing the selection or URL.
Where it overlaps the timeline, the button takes precedence for new clicks
and taps. A drag started on the timeline continues across the button. Browse
the whole list in order, including unselected photos and subsequent pages. Use
the selection button or Space to toggle the displayed photo. Clearing the last
selection does not close the preview. Keep details, zoom and fullscreen available,
but omit editing, deletion and album actions. Return to the original list position
and restore focus to the trigger or its photo when the trigger is gone.

## Photo browsing preferences

Interface & preferences stores three independent switches on this device.
They default to on, including for existing installations:

- **Immersive browsing** controls automatic hiding on Photos home only.
  Turning it off leaves the scroll scrim and viewer controls unchanged.
- **Show timeline** controls the right-hand date rail in all shared galleries.
  When off, skip timeline requests, scroll tracking for the rail and its hit area.
- **Show date grouping bar** controls the wide-screen header shortcut bar in
  all shared galleries. Hiding it preserves the selected grouping, the Sort
  and group dialog and the `A`, `D`, `M`, `Y` shortcuts.

## Immersive browsing

Only the populated Photos home gallery uses automatic hiding. Start with the
header and bottom dock (navigation and task bar) visible. Hide both after
80px of downward travel; reveal both after 32px upward or at either page end.
Measure from the last scroll extreme so small reversals do not cause flicker.
Stopping or moving the pointer across photos does not reveal controls.

- With a fine pointer, entering the top 24px reveals the header; entering the
  bottom 40px reveals the dock. Keep each visible over its controls and for
  800ms after leaving. Do not intercept photo clicks with edge overlays.
- Keep controls mounted and keyboard reachable. Keyboard focus, open menus,
  search and expanded panels keep the corresponding controls visible. Suspend
  hiding for selection and filters. The viewer manages its own controls.
- A newly reported failure or partial failure temporarily reveals the dock
  for four seconds. Progress, success and previously reported issues do not.
- Fade out over 180ms, moving the header up 12px and the dock down 16px.
  Return over 150ms without moving the grid. Skip transitions and movement
  for reduced motion. Hidden controls must not intercept pointer input.
