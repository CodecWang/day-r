# Keyboard shortcuts

Type letters in lowercase without modifiers, except for `Shift+D` in the
regular viewer. Shift is also allowed for `?` on keyboards that need it.
Hover over a shortcut-enabled icon button to see
its key in the tooltip.

**Settings → Interface & preferences → Keyboard** lets you turn off all
single-character shortcuts, including search, ratings and symbols. They
are on by default. This preference persists locally. Disabled keys are
removed from tooltips and accessibility hints. Escape and arrows still work.

| Context | Key | Action |
| --- | --- | --- |
| Shell | `/` | Open search or focus the current draft without clearing it. |
| Shell | `P`, `E`, `,` | Go to Photos, Explore or Settings, respectively. |
| Shell | `J` | Open task activity when the task bar is available, including during immersive browsing and photo selection. |
| Album list | `N` | Open New album. |
| Page or viewer | `?` | Show keyboard shortcuts available in the current context. |
| Page | `B` | Activate the visible back control, including Exit search. No control means no action. |
| Gallery | `L` | Open photo layout. |
| Gallery | `F` | Open filters, or close the open desktop filter panel. |
| Gallery | `S` | Open sort and group. |
| Gallery | `Y`, `M`, `D`, `A` | Group by year, month, day, or show all without grouping. |
| Gallery | `U` | Open the upload file picker in Photos or the current album. |
| Gallery | `R` | Reset filters without clearing the search term. |
| Gallery | `G` | Toggle Square and the previous non-square layout (including Fit), even after reload. |
| Gallery | `X` | Enter selection mode without selecting a photo. |
| Gallery or selection | `Space` | Toggle the focused photo. |
| Focused thumbnail | `←` / `→` | Focus the previous or next loaded photo in viewing order without opening it or changing selection, including in the album picker and trash. |
| Focused thumbnail | `Home` / `End` | Focus the first or last loaded photo. |
| Viewer | `←` / `→` | Display the previous or next photo. |
| Selection | `Ctrl+A` / `Cmd+A` | Select loaded photos (up to 1,000). Leave text selection in editors alone. |
| Selection | `Esc` | Exit multi-select without changing any photos. |
| Selection | `A` | Add the selection to an album. |
| Selection | `T` | Open the existing tag editor for the selected photos. |
| Selection | `D` | Confirm moving selected photos to shared trash. Never delete directly. |
| Selection preview | `Space` | Toggle the displayed photo in the list or picker draft. Viewer navigation, details, fullscreen and zoom still work; editing shortcuts do not. |
| Viewer | `B` | Close the preview without leaving its gallery. |
| Viewer | `F` | Toggle native browser fullscreen where supported. Closing the viewer releases fullscreen it opened. |
| Viewer | `Z` | From fit, show the largest available preview at 1:1. From any zoom level, restore fit and center the photo. |
| Viewer | `A` | Open Add to album for the displayed photo. |
| Viewer | `T` | Open details if needed and focus tag search. |
| Viewer | `I` | Toggle photo details. |
| Viewer | `Shift+D` | [Download the displayed original](downloads.md) without closing the viewer. Not available in selection previews or trash. |
| Viewer | `D` | Confirm moving the current photo to shared trash. Never delete directly. |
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
