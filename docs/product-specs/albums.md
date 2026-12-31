# Albums

Pins are personal shortcuts. Featured status, covers and album contents are shared within a library.

The shortcut row includes all of the current user's pins, independent of grid
pagination and grouping. Most recently pinned comes first. Editing an album
or repeating a pin does not move it; unpinning and pinning again does.
Pins without a recorded time follow timed pins in their previous date order.

Pinning keeps the current browsing position. If the shortcut row is visible,
scroll it horizontally to the newest pin. Otherwise **View** in the success
notice scrolls to and focuses the pinned shortcut. Featuring offers the same
action for an offscreen showcase. Removing either marker on a card is silent.
In album details, all four actions show a confirmation without navigating.

Albums collect library photos without copying or moving the originals. One photo can belong to several albums. Open **Albums** to browse the collection, or open an album from [search](search.md). The [gallery](gallery.md) shows its photos.

## Create and edit

Choose **New album** from the toolbar, the [empty state](empty-states.md) or the [album chooser](album-picker.md#add-to-album). Use **More → Edit album** on a card or in album details to change the title and dates.

Creating from the toolbar or empty state opens the new album. Back returns to the album list. Editing an album stays on the current page.

- Titles must be unique across the library, not just within a year. Trim surrounding whitespace and require 1–64 characters. A duplicate or invalid title keeps the form open with the draft intact and an error beside the field.
- **Album dates (optional)** starts collapsed in both forms. Show the current date or range in the collapsed summary. Expanding reveals the date rules and inputs. Collapsing preserves the draft; clear both inputs and save to remove dates. Keep date errors visible even when collapsed.
- Dates describe the event, not when the album was created. Editing them never changes the creation timestamp. Show saved dates on the large cover and in album details.
- **Use photo capture dates** in the editor fills the earliest and latest available capture dates across the album, using each photo's [local calendar](time.md). Ignore photos without capture metadata. If none have it, explain why and keep the existing inputs. The suggestion is editable and takes effect only on **Save**. Adding or removing photos never changes saved dates automatically.

| Dates entered | Meaning | Example year |
| --- | --- | --- |
| Neither | Use the creation date for ordering and grouping. Do not present it as an event date. | Created in 2026 → 2026 |
| Start only, or both dates equal | A single day. | 2020-02-29 → 2020 |
| Start and later end | A range. A cross-year album appears once, in its starting year. | 2024-12-29 to 2025-01-03 → 2024 |
| End only, or end before start | Explain the invalid range and prevent saving. | — |

## Share an album

Library owners can choose **More → Share album** to grant an existing account
outside the library read-only access by username. The album appears under
**Albums → Shared with me** for that account, without adding library membership.

Alternatively, create a public link for 1, 7 or 30 days. Copy it before
closing the dialog; only its digest is stored. Anyone with the link can view
the album until expiry. Revoke either kind of access in the same dialog.
Each grant is independent. Access includes previews of currently visible
photos, including later additions, not originals, metadata or editing tools.
Revoking access stops new requests; it cannot recall previews already viewed.

## Browse by date

Order albums newest first by start date, falling back to creation time, **before** pagination. **Year** is the default. Remember **Year** or **No grouping** locally across reloads, independently of photo grouping.

Year sections start expanded. Click the compact chevron, year and count control or use the keyboard to toggle one section. The chevron stays visible; the rest of the row is not a trigger. Merge years split across pages. While another page could extend the last year, label its count as loaded rather than final. **No grouping** shows one continuous grid without year controls.

Every album has a regular card with a square cover or placeholder, title and photo count. Pinning and featuring are independent. Neither removes, reorders or double-counts a card in the grid.

| More action | Result |
| --- | --- |
| **Pin** / **Unpin** | Add or remove a shortcut in the horizontal row above the grid. Show landscape covers with titles and counts, without a visible section heading. |
| **Feature album** / **Unfeature album** | Add or remove the sparkles on the regular card and change which albums the showcase can display. |
| **Clear cover** | Remove the chosen cover, not the photo. To set a cover, select one photo in the album gallery or use **More → Set as cover** while viewing it in the album. |
| **Delete** | Confirm before deleting the album and its memberships. Keep the photos, originals and other albums. |

## Featured showcase

Each year with at least three albums gets **one** large cover in addition to its regular cards. In **No grouping**, the same rule applies to the entire collection. Smaller groups keep only regular cards.

Alternate the showcase left and right across eligible years, starting on the left. Skip small groups and keep other positions stable when a year collapses. In a sparse row, keep a right-hand showcase next to its neighbors. On a two-column screen it spans the row.

| Featured albums in the group | Showcase behavior |
| --- | --- |
| None | Show the first album with a cover, otherwise the first album. No switch controls. |
| One | Show that album without switch controls. |
| Two to five | Show one at a time with arrows and a clickable dot for each album. |
| More than five | Keep the arrows and replace dots with a position counter, such as **2 / 12**. |

Include all featured albums, even those beyond the loaded grid pages. Show the most recently featured first and switch to it when added. Edits and repeated feature requests do not change the order. Removing and featuring again moves an album to the front. Legacy features without a timestamp follow in date order.

If loading the featured collection fails, keep the grid usable and offer retry. For example, a year with 20 albums and three featured albums has 20 regular cards and one three-slide showcase, not three separate blocks.

- Click the cover to open the displayed album. Switch with arrows, horizontal swipes or the left/right keys while focused. Arrows appear on hover or keyboard focus and remain visible on touch screens. Switching wraps at either end and never opens an album.
- Never auto-advance. Remember the displayed album separately for each year and the ungrouped view during the browsing session, including when returning from album details.
- Slide the incoming cover over the slower outgoing image. Reveal the title, photo count and optional dates just afterward. Keep the frame, controls and surrounding cards stationary. Rapid switching must not expose a gap; reduced motion switches immediately.

See the [album list design guidelines](../design/component-guidelines.md#album-list) for layout and motion details.
