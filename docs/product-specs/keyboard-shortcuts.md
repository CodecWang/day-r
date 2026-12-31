# Keyboard shortcuts

Type letters in lowercase without modifiers, except for `Shift+D` in the
regular viewer. Shift is also allowed for `?` and `+` on keyboards that need it.
Hover over a shortcut-enabled icon button to see
its key in the tooltip.

**Settings → Interface & preferences → Keyboard → Enable keyboard shortcuts**
controls app shortcuts and their hints, including `?`, `Ctrl/Cmd+A`, `Shift+D`,
Delete and Backspace. It defaults to on and persists locally per account, honoring
the previous single-character preference. Disabled bindings are removed from
tooltips and accessibility hints. Basic controls (Tab, Escape, arrows, Home,
End, Enter and Space) and native text editing still work. The Keyboard shortcuts
button always opens the full reference and indicates when shortcuts are off.

| Context | Key | Action |
| --- | --- | --- |
| Shell | `/` | Open search or focus the current draft without clearing it. |
| Shell | `P`, `A`, `E`, `,` | Go to Photos, Albums, Explore or Settings, respectively. Gallery selection reserves `A` even when adding is unavailable. |
| Shell | `J` | Open task activity when the task bar is available, including during immersive browsing and photo selection. |
| Album list | `N` | Open New album. |
| Page or viewer | `?` | Show keyboard shortcuts available in the current context. |
| Page | `B` | Activate the visible back control, including Exit search. No control means no action. |
| Gallery | `L` | Open photo layout. |
| Gallery | `[` / `]` | Decrease or increase thumbnail size by 20 px (100–600 px). Keep the current layout and anchor the visible focused photo or the first visible photo. |
| Gallery | `F` | Open filters, or close the open desktop filter panel. |
| Gallery | `S` | Open sort and group. |
| Gallery | `Y`, `M`, `D`, `0` | Group by year, month, day, or show all without grouping. |
| Gallery | `U` | Open the upload file picker in Photos or the current album. |
| Gallery | `G` | Toggle Square and the previous non-square layout (including Fit), even after reload. |
| Gallery or selection | `X` | Enter empty selection, keeping thumbnail focus or focusing the first visible photo. Press again to clear and exit. |
| Gallery or selection | `Space` | Toggle the focused photo. |
| Thumbnail | `Shift` + click or arrow | Select a contiguous range in viewing order across loaded groups. Reverse to shrink, preserving earlier selections. |
| Focused thumbnail | `←` / `↑` / `↓` / `→` | Move focus to a spatial neighbor, including across date groups, in the album picker and in trash. Stop at an edge without wrapping. Shift uses the same destination but selects in viewer order. |
| Focused thumbnail | `Home` / `End` | Focus the first or last loaded photo. |
| Focused thumbnail | `Enter` | Open the photo or selection preview without changing selection. |
| Viewer | `←` / `→` | Display the previous or next photo. |
| Viewer | `Home` / `End` | Jump to the first or last loaded photo without requesting another page. |
| Gallery viewer | `Space` | Toggle the displayed photo in the gallery selection without advancing. Editing still targets only the displayed photo. |
| Gallery, selection or trash | `Ctrl+A` / `Cmd+A` | Select all loaded photos directly when at most 1,000 are loaded. Leave text selection in editors alone. |
| Selection | `Esc` | Exit multi-select without changing any photos. |
| Selection | `A` | Add the selection to an album. |
| Selection | `T` | Open the existing tag editor for the selected photos. |
| Selection | `Delete`, `Backspace` | Open confirmation for moving selected photos to shared trash. Never delete directly or purge trash. |
| Selection preview | `Space` | Toggle the displayed photo in the list or picker draft. Viewer navigation, details, fullscreen and zoom still work; editing shortcuts do not. |
| Viewer | `B` | Close the preview without leaving its gallery. |
| Viewer | `F` | Toggle native browser fullscreen where supported. Closing the viewer releases fullscreen it opened. |
| Viewer | `Z` | From fit, show the largest available preview at 1:1. From any zoom level, restore fit and center the photo. |
| Viewer | `+` / `-` | Zoom in or out around the viewport center by a factor of 1.25 within the pinch range (fit to 5×). Leave Ctrl/Cmd browser zoom alone. |
| Viewer | `A` | Open Add to album for the displayed photo. |
| Viewer | `H` | Toggle the displayed photo's personal favorite status outside selection previews and trash. |
| Viewer | `T` | Open details if needed and focus tag search. |
| Viewer | `I` | Toggle photo details. |
| Viewer | `Shift+D` | [Download the displayed original](downloads.md) without closing the viewer. Not available in selection previews or trash. |
| Viewer | `Delete`, `Backspace` | Open confirmation for moving the current photo to shared trash. Never delete directly. |
| Viewer | `1`–`5` | Set the displayed photo's rating. Repeating a key keeps that rating. |
| Viewer | `0` | Clear the displayed photo's rating. |

## Availability

- Help lists actions available when opened. Selection replaces gallery
  controls, and viewer help excludes underlying page actions. Escape or
  Close dismisses help and restores focus without leaving the current view.
- Gallery shortcuts work in Photos, albums, tags, people and search results.
  They are unavailable during selection. Layout, sorting and grouping require
  photos. Filters remain available on empty results when their button is enabled.
  Grouping changes the same preference as the toolbar, even on narrow screens
  where the quick grouping buttons are hidden.
- The viewer replaces all page shortcuts. `D` never changes grouping while
  viewing a photo, and `B` never also navigates the page. Pending photo changes
  disable photo actions, not Back. See [ratings and tags](ratings-and-tags.md).
- Text entry, editable content, IME composition, menus, popovers, listboxes
  and modal dialogs retain their own keyboard controls. This includes a
  confirmation or mobile sheet opened over the viewer. Ignore unassigned modified,
  repeated and already handled key presses.
- Escape and arrow keys prioritize the focused interaction. For example,
  Escape can dismiss details before closing the viewer, while `B` closes the
  viewer directly.

## Registration and dispatch

Shell owns one window `keydown` listener for these shortcuts and a registry
per Shell instance. Components register by scope and key while mounted and
unregister on cleanup. Dispatch checks viewer only, or selection, gallery, page and
global in that order. The first handler that accepts the key consumes it.
Do not assign two simultaneously available actions to the same key and scope.

Use `useButtonShortcut` for a button or link. Spread its ref and
`aria-keyshortcuts` onto the control so keyboard activation reuses its click
behavior, including custom back navigation. For actions without a single
trigger, use `useShortcut` and return whether the action was handled. Supply
its availability predicate for conditional actions so help and dispatch use
the same rules. List the scope, keys and localized label in `ShortcutHelp`.
`aria-keyshortcuts` describes bindings to assistive technology; it does not
register them. Dispatch looks up matching callbacks, not DOM attributes.
