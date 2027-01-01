# Gallery and viewer

Photos, album, tag and person details, and [search results](search.md) share the gallery. Back on a detail page skips its viewer entries and returns to the source. Direct links fall back to Albums, tag management or Explore, respectively. Users can change the layout, sorting and date grouping, and select photos individually or by group. An empty gallery hides date grouping and disables layout and sorting, but keeps [filters](filters.md) available.

- **Favorites:** All members can use the viewer heart or `H` to save a photo privately, independently of ratings and tags. Open Photos → More → Favorites to browse favorites in the current library. Resetting filters stays within Favorites.
- **Selection:** Add only missing favorites, or remove favorites when every selected photo is already saved. Undo restores only the changed photos. Compact toolbars place the action in More.
- **Date groups:** Consecutive groups share a row when their photos and headings fit. Keep each date, count and group selection separate. Wrap whole groups in chronological display order as space narrows.
- **Group counts:** Show `12 loaded` while an adjacent unloaded page could extend a group, including the first group after a timeline jump. Once complete, show only `12`. Group selection applies only to loaded photos.
- **Shared-row navigation:** Jumping to a group's first row aligns its heading below the header where space permits. Keep the chosen timeline position even when adjacent groups share the same vertical position. On manual scrolling use the leftmost date of the leading shared row. Later rows in large groups and ungrouped views retain photo-level positioning.
- **Timeline:** When the gallery scrolls or has more pages and date anchors are available, use the right-hand timeline to jump to a date. On touchscreens, scroll to reveal the handle, then drag it and release at the desired date. The rest of the rail does not intercept taps or scrolling. Loading earlier photos preserves the visible position. A group spanning pages has only one heading.
- **Pagination:** Seek from the last or first visible page boundary during continuous browsing. Use offsets for random month jumps and bounded relevance lists. Reuse the initial window count while scrolling; refresh it with the gallery instead of counting every page.
- **Viewer:** Clicking a photo opens a linkable preview. Left and right arrow keys navigate. Moving the pointer near an edge reveals the corresponding arrow unless the viewer is at that end. Click anywhere in the edge zone to navigate. On touchscreens, swipe left for the next photo or right for the previous one, or tap an arrow. When zoomed, dragging pans the photo instead. `Esc` closes details before exiting the viewer.
- **Details preference:** At 1024px and above, remember the user's last explicit sidebar choice locally across viewer sessions and reloads. Opening details to edit tags does not opt in. Narrow viewers start with the sheet closed and do not overwrite the desktop preference. Trash previews never show details.
- **Move to trash:** After a successful move, show the next photo in the
  current gallery order, including across page boundaries. At the end, show
  the preceding photo. Close only when there is no neighbor. Do not request
  the removed photo again or show a missing photo alert. Failed moves leave
  the current photo open; genuine errors still surface.
- **Touch:** Tap the photo to hide or show controls. Double tap to zoom in at that point or return to fit. Pinch to zoom up to 5× and drag to pan. At fit, a horizontal drag reveals the adjacent photo as it moves into view. Release to switch or drag back to cancel. Pull down to close the viewer. Open the details panel with the info button, not an upward swipe.
- **Fullscreen and zoom:** `F` toggles browser fullscreen without changing the fit mode. Pinch on the photo with a trackpad to zoom around the pointer from fit to 5× fit, or press `+` / `-` to zoom around the center. Drag or scroll with two fingers to pan. From fit, `Z` shows the largest available preview at one CSS pixel per preview pixel, not the original file. From 1:1 or any zoom, `Z` restores fit and centers the photo. Pinching back to fit or navigating to another photo also resets zoom. See [keyboard shortcuts](keyboard-shortcuts.md).
- **Details:** Inspect filenames, storage locations, file size, original dimensions, capture metadata and visible [people](people.md). Edit [ratings and tags](ratings-and-tags.md). Each file copy has its own filename and [source-relative location](content-sources.md#storage-locations-and-names). Expand the list for more than three copies. Hover, focus or activate a location to see the full path; copying includes the filename.

Use [Add to album](album-picker.md#add-to-album) from the gallery or viewer to choose a destination. Inside an [album](albums.md), select one photo to set its cover or use [Add photos](album-picker.md#add-photos) to add and remove members together.

## Returning to the grid

On navigation, the gallery follows the **displayed** photo, not a still-loading
request. Leave the scroll position alone if the tile is already in view.
Coalesce rapid navigation and prefetch one page when at most three loaded
photos remain after the current one. A failed prefetch does not prevent
returning or browsing the loaded photos.

Closing returns to the current tile, including across pages. Recheck its
position if a pending page rearranges the grid. Do not wait for the grid
thumbnail to load. When the tile is missing, fade out without leaving a
hidden tile behind. In the [album picker](album-picker.md) and an expanded
[map list](places.md), scroll only the inner photo list, never the page or
map. A collapsed map list stays collapsed.

## Animated photos

Mark photos with a generated animation in the grid, but show only static posters
there and when preloading neighbors. Play the [GIF or WebP](media.md) in the active viewer only.
With reduced motion, wait for an explicit play action. Stop returns to the
poster; play starts again. Navigation and closing remove the animation.
Keep the still visible and offer retry if playback cannot load.

## Picking in the gallery viewer

Press Space on the viewer canvas or navigation arrows to toggle the displayed
photo without advancing. The first pick reveals the selection toggle at the
start of the toolbar. It follows the gallery's selection mode, not the way the
viewer opened. Clearing the last pick hides it immediately unless selection
mode was explicitly entered. While selecting, show the total selected across
pages, including zero. Keep controls visible until manually hidden by tapping
the photo. Resume the three-second idle timeout on exit from selection mode.
Keep picks on return to the gallery. Rating, tagging, adding to an album,
downloading and trashing still act on the displayed photo only. Remove a
trashed photo from the selection. Home and End jump within the loaded photos.

Leaving the gallery clears its selection. While selection mode is active,
including at zero picks, keep dates, cameras, places, maps, tags and people
visible in details without links to other pages. Keep in-place editing and
copying available. Restore the links when selection mode ends. Back and
global navigation remain available.

## Selection preview

On touchscreens, hold a photo for 450ms to select it and enter selection mode.
Moving more than 10 CSS pixels, scrolling or adding a second finger cancels
the hold. A short tap still opens the viewer. On devices with a coarse primary
pointer, use More → Select in the toolbar to enter with zero selected, like `X`.
Hide the top-left selection buttons only while browsing on these devices.

Press `X` in a non-empty gallery to start with no photos selected and keep
selection mode active until dismissed, even after deselecting the last photo.
Actions that need photos are disabled at zero. `Ctrl+A` or `Cmd+A` selects
loaded photos in selection mode. `Esc` or `X` exits. `X` preserves thumbnail
focus or focuses the first visible photo. Use arrows to move, Space to toggle
selection and Enter to preview without changing selection.

With shortcuts enabled, Shift-click a thumbnail or its selection control to
select from the most recent individual selection. Shift-arrow starts from the
focused photo if there is no anchor. Both follow viewer order across loaded
groups, keep selections outside the range and allow reversing to shrink it.
The gallery, viewer and trash share a 1,000-photo selection limit. Count
distinct IDs, including earlier picks outside the loaded window. Reject a
single pick, range or group that would exceed the limit with one warning.
Do not partially select the group or move the range anchor. Deselecting
remains available. Select-all replaces the selection with loaded photos
and is unavailable when more than 1,000 are loaded. Album drafts retain
their separate [1,000-change save limit](album-picker.md).

In selection mode or with favorite indicators enabled, let users scroll the last row above the Shell dock
with the same gap as between the toolbar and the first ungrouped row.
Entering selection mode does not scroll the gallery automatically.

In selection mode, the photo and top-left control toggle selection. The bottom-right
preview action opens the same viewer without changing the selection or URL.
Browser or system Back closes the preview first, even after switching photos,
without leaving the list or losing changes to the selection or album draft.
Where it overlaps the timeline, the button takes precedence for new clicks
and taps. A drag started on the timeline continues across the button. Browse
the whole list in order, including unselected photos and subsequent pages. Use
the selection button or Space to toggle the displayed photo. Clearing the last
selection does not close the preview. Only the album picker and Trash use
the reduced toolbar with selection at the top and no editing, favorite,
download, deletion or album actions. Trash also omits details. Return to the displayed photo
and focus its preview control when available, including in Trash and the
album picker. Fall back to the opening trigger if the target is missing.

## Photo browsing preferences

The shared photo size defaults to 180px on phones (coarse primary pointer
and viewport short side below 640px), and 220px elsewhere. Reset layout
uses the same defaults. Saved sizes are preserved.

Interface & preferences stores three independent switches on this device.
They default to on except for the phone timeline. Saved choices take precedence:

- **Immersive browsing** controls automatic hiding on Photos home only.
  Turning it off leaves the scroll scrim and viewer controls unchanged.
- **Timeline** controls the right-hand date rail in all shared galleries.
  It defaults to off on phones, including landscape phones.
  When off, skip timeline requests, scroll tracking for the rail and its hit area.
- **Date grouping bar** controls the wide-screen header shortcut bar in
  all shared galleries. Hiding it preserves the selected grouping, the Sort
  and group dialog and the `0`, `D`, `M`, `Y` shortcuts.
- **Favorite indicators** is off by default. It controls thumbnail hearts and
  quick actions without affecting viewer, selection or filter actions.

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
