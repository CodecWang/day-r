# Responsive design

Use this with the [design principles](design-principles.md), [tokens](design-tokens.md)
and [component guidelines](component-guidelines.md). Preserve capabilities, not
identical layouts. A narrow desktop window is not a phone. A large touchscreen
is not a mouse. Do not branch on user agent or introduce a global `isMobile`.

## Decide what to measure

1. **Viewport** determines navigation and panel layout. Use Tailwind's default
   breakpoints. Widths below are CSS pixels at the default font size.
2. **Available space** determines how many controls, columns and fields fit.
   Prefer wrapping, auto-fit grids and container queries inside cards, dialogs
   and toolbars. Account for back buttons, expanded sidebars, counts and long
   translated labels. Never infer a component's width from the device model.
3. **Input capability** determines what can be hidden until hover, independently
   of width. Use pointer events for the current gesture, not screen dimensions.
4. **Available height** determines scrolling. Treat landscape phones, short
   windows and virtual keyboards separately from width.

| Layout | Viewport | Settings | Filters and photo details |
| --- | --- | --- | --- |
| Compact | below `sm` (640) | Category index, then detail with Back | Full-screen modal |
| Medium | `sm` to below `lg` (640–1023) | Icon rail by default, expandable | 384px modal drawer |
| Expanded | `lg` to below `xl` (1024–1279) | Expanded navigation by default | 320px non-modal sidebar |
| Large | `xl` and up (1280+) | Same as expanded | Same as expanded |

Support 320px without page-level horizontal scrolling. 375px is a test size,
not another breakpoint. `md` (768) may enable optional density such as two
help columns. Preserve explicit navigation choices within the settings layout.
An open non-modal sidebar reduces the space available to the rest of the page.

## P0 — visible and reachable actions

- Show essential controls without hover by default, including selection,
  group selection, album actions and preview. Only defer secondary controls
  to hover on hover-capable fine pointers (`fine-hover` in Tailwind). Do not hide required entry points
  on devices that also advertise a coarse pointer. Keep touch controls visible
  on tablets. On compact screens keep selection and management actions visible
  even with a mouse. Reveal on keyboard focus, retain while open or selected,
  and give icon-only actions translated accessible names.
- For a coarse primary pointer, expose Select in the gallery toolbar's More menu instead
  of showing a checkbox on every photo during browsing. Show all checkboxes
  in selection mode, including the album picker and Trash.
- Separate glyph size from hit area. Aim for at least 24px for fine pointers,
  32px for dense touch actions and 44px for primary touch actions. Preserve
  the 16px photo selection indicator. Enlarge its hit area inside the tile
  without stealing adjacent targets, the preview or the image center.
- Keep Back, clear selection and count reachable. Keep the contextual action
  (add to album, remove from album or restore) prominent when it fits. Put
  lower-priority and destructive actions in **More** before shrinking targets.
  Selecting inside an album puts **Add to album** in More. Never remove an
  action solely because its direct button no longer fits. Preserve permission
  checks, shortcut scopes, pending states and focus return to the visible trigger.
  Use the named `header` container: direct secondary selection controls and
  upload/add labels require `sm` and 38rem of usable header width (640px
  minus two 16px gutters). The optional centered grouping bar needs 46rem.
- In the gallery viewer keep the photo primary. Keep album picker and Trash previews focused on
  selection. A visible preview button wins a new tap over the timeline; an
  existing timeline drag keeps pointer capture.

## P1 — panels, forms and overlays

- Use the shared sticky page header and its scroll scrim. Do not duplicate it
  over non-sticky section headings. Keep the settings navigation independently
  scrollable and retain link names and current state when collapsed.
- Adapt form and dashboard columns to available inline space. Keep short dialog
  actions together when they fit. Stack actions when labels or action count
  require it; preserve the primary action and keyboard order. Let tall content
  scroll, not the page behind a modal. Keep close, validation and submit controls
  reachable when the viewport shrinks.
- Use dynamic viewport units and safe-area insets for edge controls. Avoid
  double-counting browser insets. Keep the last action above the Shell, including
  with an open keyboard. Do not disable zoom. Floating notices must remain
  dismissible and must not permanently block the next operation. Keep overlay
  hit areas local; prefer placement and spacing over escalating z-index.
- Preserve the user's theme, glass/solid material and reduced-motion preference.
  Respect keyboard focus, Escape, scroll position and selection across resize.

## Phase 6 — cross-device acceptance (P2)

For each change run focused browser tests first. For release-wide review,
sample the following matrix rather than testing every Cartesian combination:

| Environment | Exercise |
| --- | --- |
| 320×568, 390×844 | Long labels, selection and overflow actions, bottom navigation |
| 844×390 | Landscape, short dialogs, form focus and keyboard dismissal |
| 639/640×800, 1023/1024×768 | Resize across navigation and panel boundaries with state open |
| 768×1024 touch, 1280×720 touch + mouse | Selection, menus, tooltips and drag vs tap |
| Narrow mouse window, 1280×720 and 1440×900 desktop | Hover, Tab, Escape, shortcut help and sidebars |

Walk Photos → selection → preview → return, album membership and cover changes,
search/people/tags, trash restore, settings navigation, task history and a long
form. Include loading, empty, error and busy states. Check both languages,
light/dark, glass/solid, zoom and reduced motion. Verify actual pointer hits,
no clipped controls, no unintended page overflow and correct focus after close.
Run representative Chromium, WebKit and Firefox flows. On physical iOS and
Android devices also verify cutouts, browser chrome, soft keyboards, rotation
and touch gestures; emulation alone does not certify these. Record failures
with route, viewport, input, browser, steps and a screenshot or trace. Add a
focused regression test when fixing a reproducible failure.
