# Ratings and tags

Ratings and tags belong to photos, not albums. The library, search and every album share one set of attributes. Each photo can be unrated or have one to five stars and any number of tags.

- **Single photo:** Edit from details or a single selection in the gallery. Changes save immediately. Click the current rating to clear it. The viewer also accepts keys `1` through `5`. A failed rating update restores the previous value and allows retry. The viewer stays open if the edit removes the photo from the current filter.
- **Tags:** Use the plus button to search or create a tag. Removing a tag from a photo does not delete the tag.
- **Multiple photos:** Use More to set or clear a rating or choose a tag operation. Changes apply on submission.
- **Selection shortcuts:** `T` opens the same tag editor as More. Use More to rate selected photos; number keys only rate photos in the viewer.

| Operation | Two photos initially tagged Mountain and Sea, respectively |
| --- | --- |
| Add Travel | Mountain and Travel; Sea and Travel |
| Replace with Travel | Only Travel on both photos |
| Clear | Neither photo has tags; no new tag is required |

In Settings, tag management supports search, creation, photo counts, renaming and deletion. Names must be 1–64 characters and unique after trimming and case normalization. Deleting a tag removes its associations, never photos. Clicking a tag in photo details or management opens `/tags/:tagId` across the library. More offers the same rename and delete dialogs. Renaming preserves the link; a missing ID never shows the full library.
