# Ratings and tags

Ratings are personal; tags are shared within a library. Both follow the photo across search and every album. Each member can leave a photo unrated or give it one to five stars.

- **Single photo:** Edit from details or a single selection in the gallery. Changes save immediately. Click the current rating to clear it. In the viewer, keys `1` through `5` set the rating without toggling it off; `0` clears it. A failed rating update restores the previous value and allows retry. The viewer stays open if the edit removes the photo from the current filter.
- **Tags:** Use the plus button to search or create a tag. Removing a tag from a photo does not delete the tag.
- **Multiple photos:** Use More to set or clear a rating or choose a tag operation. Changes apply on submission.
- **Selection shortcuts:** `T` opens the same tag editor as More. Use More to rate selected photos; number keys only rate photos in the viewer.

| Operation | Two photos initially tagged Mountain and Sea, respectively |
| --- | --- |
| Add Travel | Mountain and Travel; Sea and Travel |
| Replace with Travel | Only Travel on both photos |
| Clear | Neither photo has tags; no new tag is required |

In Settings, tag management supports search, creation, photo counts, renaming and deletion. Names must be 1–64 characters and unique after trimming and case normalization. Deleting a tag removes its associations, never photos. Clicking a tag in management or in photo details outside selection mode opens `/tags/:tagId` across the library. More offers the same rename and delete dialogs. Renaming preserves the link; a missing ID never shows the full library.
