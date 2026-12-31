# Album picker

**Add to album** starts with photos and asks for a destination. **Add photos** starts with an album and lets you change its membership.

## Add to album

Select up to 1,000 photos in the [gallery](gallery.md) or open one in the viewer. Inside an album, use **More → Add to album** for a selection. Elsewhere use **Add to album** directly on the toolbar. `A` opens the same chooser with the selected count in either case.

- Choose a destination from a scrolling grid of two or three columns. Each tile shows a square cover or placeholder, title and photo count. Pinned albums come first, most recently pinned first. Other albums follow, newest created first. Load more as the grid scrolls. There are no year sections or featured showcases here.
- While loading, show one row of placeholders matching the responsive album cards. Use the natural height of the loaded grid, scrolling above 60dvh.
- **New album** stays above the grid. It opens the [creation form](albums.md#create-and-edit) as a second step in the same dialog, with focus on the title. Cancel or `Esc` returns focus to **New album**. **Save and add** creates the album, adds the selected photos and closes the chooser. If adding fails, the new album stays focused in the grid. Press `Enter` or click its tile to retry without creating another album.
- Choosing a tile adds the photos immediately, using the first selected photo as the cover. Existing memberships are not duplicated. Success closes the chooser; failure keeps the selection available for retry.

## Add photos

Choose **Add photos** from an album toolbar or empty album to edit membership in one window. The picker opens from the toolbar or, for the empty state, the Shell bar. It pages through the library by month, newest first, without changing gallery grouping preferences.

Use the gallery layout, spacing and corners with a separate 160px target size.
The [selection preview](gallery.md#selection-preview) follows the picker's
library order and changes only its draft. Its selected count includes unloaded
members: use the initial album count plus draft additions minus removals.
The grid follows the displayed
photo across pages. Closing the preview returns to its tile without moving
the underlying gallery, dismissing the picker or saving changes.

1. Existing members start selected. Click a photo to toggle it. Group selection affects only loaded photos in that group, leaving unloaded members untouched.
2. Selections persist across pages. The footer counts additions and removals separately. Toggling back to the original state removes that change. Reset restores the opening selection.
3. Saving is disabled while a save is pending, when nothing changed, or when additions and removals together exceed 1,000. Additions alone save directly. Removals require confirmation and never delete photos from the library.
4. Closing with unsaved changes requires confirmation. Retrying a failed page load or save preserves the draft.
5. Saving preserves an existing cover unless that photo is removed, in which case the cover is cleared. An album without a cover can use the first added photo.

**Confirmations are steps, not stacked dialogs.** For removal or discard, the same panel shrinks and focuses the confirmation heading. Removal confirmation states the number of photos leaving the album and applies additions and removals together. Cancel, `Esc` or dismiss returns to the picker with edits, scroll position and focus restored. A failed removal stays on confirmation for retry. Confirmed discard or a successful save closes directly to the original bar.

**Uploading is separate.** Choose files and a destination source from the footer. The upload task targets the current album. Cancelling or submitting an upload returns to the picker with selections intact. Resetting the selection does not cancel a submitted [upload task](task-center.md).
