# Component Guidelines

This document records only DayR-specific additions and exceptions to
[shadcn/ui](https://ui.shadcn.com/docs/components). Otherwise, follow the official
documentation and shadcn skill, using APIs supported by the installed component
source. Upstream documentation changes do not automatically update local code.

See the [design principles](./design-principles.md) for product direction and
[design tokens](./design-tokens.md) for theme configuration and extensions.
Follow [responsive design](./responsive-design.md) for breakpoints, input
capabilities, available space and cross-device checks.
Follow [UI writing](./ui-writing.md) for bilingual copy, tooltips and accessible names.
Add rules here only when DayR deliberately differs from or extends upstream.

## Shape Rules

### Navigation, Action Bars, and Buttons

Use `rounded-full` for:

- The floating navigation bar and its navigation items.
- Action bars, including the shared `ActionToolbar` surface.
- Icon buttons, through the shared `IconButton` component.
- Text action buttons, with or without a leading/trailing icon, including
  primary, secondary, destructive, ghost, and outline actions.

Apply the shape to the visible surface, not just its wrapper, subject to the
accepted Motion exceptions below. Use the shared `IconButton` for icon actions.

Text action buttons include save, cancel, retry, reset, create, and load-more
actions. This rule does not turn every semantic `button` into a pill: menu
items, photo hit areas, and specialized selection controls retain their roles.
Inputs, cards, menus, and dialogs are not covered by the pill-button rule.

- Use `default` for the primary action, including confirmation of long-running
  maintenance. Requiring confirmation alone does not make an action destructive.
- Use `destructive` for actions that delete or overwrite user data or settings,
  including merging people and replacing content sources. Mark destructive menu
  items and final confirmations, but keep toolbar icon triggers neutral.
- Use `outline` for Cancel in standard dialogs and `ghost` for Back in multi-step
  flows. If one button serves both roles, change its style with its label.

Use `CopyButton` for inline file paths, coordinates and task IDs. Show a checkmark
and updated accessible name for 1.8 seconds after each successful copy, even
after hover or focus leaves. Show failures inline with selectable text. A copy
action in a menu that closes can still use a success toast.

Open single-select lists below or above the trigger (`popper`) rather than
aligning the selected item over it. Keep compact and full-width trigger shapes.
An expanded toolbar panel is a dialog surface, not a pill-shaped action bar.

In morphing dialogs, reserve 4px inside the scrolling body for the 3px
keyboard focus ring. Offset that padding with negative margins so the panel's
content alignment and resting dimensions stay unchanged.

Reserve the resting Shell bar's height and bottom offset in `main` so the
last controls can scroll above it. Photo galleries keep only device safe-area
padding, including galleries in albums, search, tags and people. Illustrated
empty pages reserve the bar's footprint in their own layout instead of twice.
Center the group below all in-flow controls, allowing natural
document scrolling rather than fixing its position or measuring it with JS.

Use the Unicode Dayℝ wordmark on sign-in, initial setup and About.
Keep DayR in accessible names, titles and prose.

Photo search is modal outside search results and non-modal on results.
Use the static, transparent DayR
Orbit mark in the center search button, at the standard icon size. It
transitions to a magnifier at the leading edge of the input, without scaling the field or
suggestion text. Suggestions and the bottom input row share a single Shell
surface: no detached popover, gap, second border, shadow, or material layer.
The surface grows upward from the resting bar, including an initial search
hint when there is no history, and resizes with suggestions. Keep the input
row anchored to the bottom and bound the suggestion body to the visible
viewport when the on-screen keyboard opens. A stable viewport projection root
allows the frame and surface to morph together without stretching controls.
Keep the dock in a shared `LayoutGroup` so focus changes and asynchronous
suggestions animate the outer frame even when only the search child renders.
Anchor the bar's relative layout to the dock's bottom edge so nested resize
animations cannot pull it down while suggestions collapse.
The fixed viewport root also needs `layoutScroll` so route-driven document
scroll resets do not replay as a bottom-entry animation.
Anchor that root with `bottom: 0` and leave `top` auto so Chrome can move it
with the mobile address bar. Use `100lvh` to keep the transparent search
overlay covering the viewport without resizing the layer during the gesture.
Keep the resting navigation's 36px controls, 4px padding, and 1px border.
Follow [immersive browsing](../product-specs/gallery.md#immersive-browsing)
on Photos home. Keep the sticky header and dock mounted; animate opacity and
individual CSS translation separately from Motion's layout transforms.
Do not put photo grids in this panel. Submit to the photo gallery, and keep
the committed result when the bar collapses. "Exit search" returns to the
history entry before the entire search session, including after query changes
or opening photos. Direct search links without an origin return to Photos.
Entering, reloading, or returning to search results activates the input mode
without stealing focus or opening suggestions; explicit Shell search activation
focuses the field. Users can still collapse it manually.
Press `/` to open or refocus Shell search without changing the draft. Leave
typing, IME composition, modified shortcuts, dialogs and the viewer alone.
`B` activates the visible back control, including Exit search, rather than
stepping through browser history. Use the shared [keyboard shortcut bindings](../product-specs/keyboard-shortcuts.md)
for page, gallery and viewer controls. The viewer's `B` only closes the preview.
Return to a known origin using its history entry, not a new link to the same
list. Without a recorded origin, replace the current entry with the designated
parent. Opening a photo adds one entry; changing photos replaces it. Closing a
direct photo link removes only its photo parameter.

Restore the originating card and scroll position on return, or focus the page
heading if the item disappeared. Keep valid local gallery filters and list
queries in memory per visit, not in shared URLs or user preferences. Reloading
or entering from primary navigation starts fresh. Search and map filters still
follow their URLs. Do not restore selections, open menus or edit dialogs.
Shared icon button tooltips append the enabled shortcut from `aria-keyshortcuts`
without changing the accessible button name or repeating the key to screen readers.
Shortcut help has no spatial trigger. Use the default centered dialog rather
than morphing it from the Shell. For more than eight actions at `md` and
above, balance the list across two columns. Keep each label and its keys
together, with the heading and close control outside the scrollable list.
Keep "Exit search" in the result header rather than duplicating it in the empty
state. The empty-state "Clear filters" action clears filters, not the query.
Both search and the result toolbar use the same filter panel.
Selecting a tag, person or album suggestion saves the selected collection
by type and ID, not the typed prefix. Show its name and type in recent searches.
Selecting it again opens its detail page without changing the committed search.
Only search results and the full Places map sync filters to the URL.
Temporary search uses a transparent overlay without dimming or blur. Trap
focus in search and lock background scrolling while allowing suggestions to
scroll. An outside click only cancels search, discards the unsubmitted draft
and restores trigger focus. On results, let the clicked action proceed and
only hide suggestions, keeping the input and draft available. Keyboard blur
alone does not cancel search.
Escape dismisses suggestions before collapsing search and restoring trigger
focus. Existing modal Shell and task panels take precedence over search.
Disable the whole action toolbar while the current list is pending without
data, not during pagination or background refresh. In the viewer, disable
actions while waiting for the requested photo to appear, not while upgrading
its resolution. Keep back, exit and close controls outside this disabled group.
An empty album list disables grouping but still allows album creation.

Disable the gallery toolbar's layout and sort/group triggers when no photos
are displayed, including empty libraries, albums, and search results. Keep
filter controls enabled so users can recover from an empty filtered view.
Hide the header's time grouping bar when the gallery has no photos.
The desktop filter sidebar sits above Shell but below modal overlays. Center
the dock in the remaining gallery width so its controls stay accessible.
Drive both positions from the same route-scoped open state, not the presence
of the fading panel in the DOM. Mobile sheets do not shift the dock.
Album, tag and person details return to the originating page, skipping their viewer entries.
Direct links fall back to Albums, tag management and Explore respectively.

Place the selection button in the upper-left corner of each photo thumbnail.
Clear the selection when leaving its gallery so returning starts in browsing mode.
Keep bulk photo-selection actions in the sticky `ActionToolbar`, not in conditional
rows above the photo list. In albums, show "Set as cover" only for a single
selected photo. When space is tight, keep clear selection, the count and the
contextual action visible: add to album in galleries, remove from album in
albums, restore in trash. Collect select-all, cover and destructive actions
in More. Inside albums keep Add to album in More at every width. Download,
rating and tag editing are in More on every screen size in both library and
album selection toolbars. Confirm partial downloads from the same toolbar,
preserving selection and scroll.

### Collapsible Sections

Shared Collapsible content animates height and opacity on toggle (200ms open,
160ms close), not on initial render or with reduced motion. Put vertical padding
inside the animated element so it can shrink to zero.

### Spacing, corners and elevation

- Use 4px gaps inside compact bars, 8px between closely related controls,
  12px for rows and fields, 16–20px inside groups and 24px between sections.
  Use 16px settings group padding (24px from `sm`). Align the task card
  summary, history heading, rows and errors to the same 20px inset.
- Use `rounded-md` for fields and menus, `rounded-xl` for information cards
  and `rounded-2xl` for settings groups and task cards. Preserve the pill,
  photo and Motion exceptions below.
- Joined outline toggles share borders only in a single row. Give the group
  a query container (a `FieldGroup` already provides one). Below 15.25rem
  of available width, allow wrapping with separate rounded borders and 8px
  gaps. Keep the five rating stars together; the comparison control may sit
  above them. Never hide overflowing choices or reduce label size to fit.
- Keep structural borders quiet. Use `shadow-xs` for subtle control depth,
  `shadow-sm` for information cards, expanded task cards and transient
  overlays, and no drop shadow for settings groups, resting bars or docked
  panels. Map markers may use `shadow-md` over detailed map imagery.

### Control states

- A hovered choice must not look selected. Outlined toggles and layout choices
  keep a neutral fill and inset outline while selected, including on hover.
  Press feedback is temporary and does not resize controls. Preserve the
  dedicated bar states, tab underline, rating fills and selection checkmarks.
- Keep keyboard focus distinct from selection. Use a high-contrast ring on
  buttons and switches. Photos use an inset white and black outline following
  the tile radius so neither clipping nor image brightness hides focus.
- Keep the off switch track visible and distinguish on/off by thumb position.
  Disabled controls retain their state but do not respond to hover or press.

### Typography

- Keep the system sans-serif stack and Tailwind's existing type scale. Use
  medium 20px page and settings titles, 18px settings groups and 16px content
  groups. Compact page headers use 16px to leave room for actions.
- Use semibold 18px dialog and 16px card titles with `leading-snug`. Wrap long
  titles rather than truncating them. Where a close button is present, keep
  the title at least 8px clear of its hit area without narrowing the body.
- Use 14px regular body text, medium labels and actions, and 12px secondary
  details. Prefer `FieldLabel` for standard form labels. Allow long material
  names to wrap beside the radio without shrinking it or stacking the cards.
- Use monospace for task IDs, paths, checksums and shortcut keys. Use tabular
  figures for changing counts, progress and comparable statistics. Task details
  pair muted 12px labels with medium 14px values. Keep overview totals and
  decorative task percentages at their dedicated display sizes.
- Reserve single-line truncation for constrained navigation and list previews.
  Keep full paths, errors and confirmation text readable across lines.

### Interface copy

- Name the action in the dialog title and submit button. Use the description
  for consequences, not a second “Are you sure?” question. Identify the item
  or count, who is affected, and what stays available. Keep explicit consent
  labels for downloads, network access and bulk changes.
- Use “This cannot be undone.” / “此操作无法撤销。” for irreversible changes.
  When only some data is lost, name what cannot be restored instead. Distinguish
  removing an album membership, moving to library-wide Trash, and deleting
  originals. Keep manual recovery instructions in the [Trash footnote](../product-specs/deletion.md).
- Name the failed action and give a useful next step. Keep specific causes
  instead of replacing them with a generic failure.
- In Chinese use 启用/停用 for features, 打开/关闭 for panels, 星级 for the
  attribute and 评分 for the act of rating. Use 原图 for viewing and downloading,
  原始文件 for storage. 清空 empties a collection, 清除 removes a value and
  重置 restores defaults. Space Latin terms such as AI 模型 and 任务 ID.
- Quote names with 「」 in Chinese and “ ” in English. Keep both locales aligned
  on consequences and scope; localize counts and plurals rather than copying syntax.

### Form validation

- Keep labels, required semantics and autocomplete. Show localized `FieldError`
  text next to the affected input, with `data-invalid` on its field and
  `aria-invalid` and `aria-describedby` on the control. Focus the first invalid
  input on submission, including after a name conflict. Preserve the draft.
- Validate accounts on submit. Clear a field error when its value or a value
  it depends on changes, not on unrelated edits. Keep sign-in failures generic.
- Do not mark a pristine empty form as invalid. Check names and date ranges
  during editing. Block repeat submissions of a known duplicate until its
  normalized value changes. Keep transient failures retryable. Prevent edits
  to values being saved.
- Keep map consent visible but disabled until the URL and attribution are
  valid. Show file format problems at the file input; use an alert for
  insufficient disk space. Keep live search, filters and confirmation keywords
  independent of submit-time validation.

### Icons

- Use Lucide's default strokes. Let buttons and menus size their icons (normally
  16px); use 12px for compact inline actions and 14px for compact statuses.
  Larger heading and placeholder icons need not change the size of action icons.
  Keep touch targets independent of glyph size.
- Prefer outlines. Fill stars for selected ratings and sparkles for featured albums, using
  the current foreground. Keep translated names on icon-only controls.
- Use `FolderMinus` to ignore a directory and `FolderPlus` to create one.
  Distinguish refresh (`RefreshCw`), retry (`RotateCw`) and reset (`RotateCcw`).
  When viewer pagination fails, change the next arrow and its label to retry.
- Share `taskStatusIcons` between the task pill and task rows. Cancellation
  uses `Ban`, not the failure `CircleX`. Spin the running icon in the pill,
  keep rows static and respect reduced motion.

### Reset Actions

- Use a rounded ghost Button with a leading `RotateCcw` icon and visible text
  for layout, sorting/grouping, filter, and album-picker draft resets, including
  the filtered empty state. Keep the standard button foreground.
- Show resets only when their scope differs from its defaults or editing
  baseline; hide them again after resetting or manually restoring that state.
  Keep a visible reset disabled while its existing save operation is pending.
- Name the affected scope: sorting/grouping must not reuse "Reset layout".
  Filter-group headers use the compact visible label "Reset" with a full
  accessible name identifying the group.
- Resetting presentation or a draft is not clearing saved photo metadata,
  clearing selection, or confirming discarded edits; retain those distinct actions.

### Motion timing

Use these ranges as guidance, not a single duration for every interaction:

- 100–150ms for hover, tooltips and small feedback; 150–200ms for menus,
  selection and disclosures. Standard disclosure arrows rotate over 200ms.
  Buttons transition colors, borders, shadows and opacity only. Opt in to
  movement or resizing where the interaction calls for it.
- 200–320ms for panel changes. Sheets ease out over 300ms on entry and close
  over 200ms; the backdrop fades over 150ms. Use the shared `morphTransition`
  spring for shared layouts rather than imposing a fixed duration.
- 320–480ms for viewer entry and album slides; 500–1000ms for temporary
  emphasis such as locating a date. Keep illustration and progress timing
  independent.

Gate CSS entry and exit animations with `motion-safe` on the animation itself:
state selectors can override a plain `motion-reduce:animate-none`. With reduced
motion, show the final panel, overlay, menu, tooltip, suggestion list or
selection state immediately. Preserve interaction delays such as tooltip
dwell time, keyboard navigation and focus restoration.

### Accepted Motion Exceptions

Centered dialogs without a morph anchor use a small upward spring and fade
on entry, then fade and settle downward on exit. `DialogContent` handles
reduced motion centrally. Set `animated={false}` when the caller owns the
animation, as in the fullscreen photo viewer.

Numeric radii on the existing animated surfaces are accepted exceptions:

- [ActionToolbar](../../apps/web/src/components/ui/action-toolbar.tsx) and the
  [Shell bar](../../apps/web/src/components/shell/shell.tsx), and its adjacent
  [task bar](../../apps/web/src/components/tasks/task-bar.tsx) use an
  inline `borderRadius: 24` on their visible shared-layout surfaces. Retain it for
  the current Motion implementation; it is not a defect to remove merely
  because the wrapper and `.glass` class use `rounded-full`.
- **Provisional:** [DialogContent](../../apps/web/src/components/ui/dialog.tsx)
  uses an inline `borderRadius: 32` for morph panels. Retain this value
  for now and revisit it with the dialog design.

These values apply to the existing Motion surfaces, not to all animated
elements. They are implementation exceptions, not new global radius tokens.
Changes must preserve shared-layout scale correction, the resting shape, and
open/close transitions without stretching content.
Keep toolbar-panel dismiss controls anchored to the fixed dialog frame, outside
the morphing surface and scrolling body. As Shell panels expand upward, keep
the content and dismiss control anchored to the surface's top edge with
position-only layout correction. Keep the dismiss control outside the
scrolling body. Neither should stretch or lag behind the panel.
On dismissal, overlap the toolbar content fade-in with the surface shrinking
back. Drive content visibility from the dialog's open state, not its eventual
unmount, and skip the fade delay when reduced motion is requested.
Keep both `layout` and `layoutRoot` on the sticky `PageHeader`: the root needs
pre-update layout snapshots so child projections cancel document-scroll changes,
including scroll clamping when gallery loading temporarily shortens the page.
Keep toolbar-to-dialog shared-layout transitions enabled; do not compensate
for document scrolling with manually calculated toolbar transforms.

### Dialog dismissal

- Keep a visible close control in place during submission. Use `dismissDisabled`
  to disable it and block Escape and outside dismissal until the request settles.
  Disable footer actions too. Keep failed submissions open for correction or retry.
  This includes adding photos to an existing album, not just creating one.
- Use a 32px round ghost target for the dialog's 16px close icon. Keep the
  icon inset 16px from the top and right and anchored while the body scrolls.
  Confirmation dialogs with Cancel need not add a redundant close button.
- In multi-step person edits, Back, Escape, outside dismissal and the close
  button return one step at a time. Preserve selected faces and the destination
  search when returning from confirmation. Dismiss the dialog at the first step.
- Restore focus to the triggering control. When a map package operation removes
  or disables that control, focus the package section without scrolling.

### Explicit Dialog Origins

- For new top-level dialogs, explicitly select the supported bar containing
  the trigger: `morphFrom="toolbar"`, `morphFrom="tasks"` or `morphFrom="shell"`.
  For triggers outside a supported bar, default to `morphFrom="shell"` at the
  call site. This is a design default, not implicit anchor inheritance.
- If the intended anchor is unavailable, detached or cannot be measured
  before opening, use a regular centered dialog without a morph. Do not
  switch origins just because focus moved into the dialog. Keep keyboard
  focus inside while open and return it to the trigger or a stable fallback
  when closing. Nested dialogs retain the explicit exceptions below.
- Toolbar operations keep their nearest `ActionToolbar` origin and top-right
  placement. Gallery layout/sort panels and viewer add-to-album/delete panels
  align their right edge with the actual toolbar bounds, including when a
  filter or details sidebar shifts the toolbar. Reuse `alignToolbar` rather
  than applying a fixed sidebar offset; preserve the closing morph and focus.
  Apply this to selection-mode album picking, deletion and removal dialogs too,
  in both the library and album galleries. New album is a `morphResize` step
  inside the album picker. Focus the title input on entry. On cancellation
  focus New album. Save and add closes the picker on success. If adding fails
  after creation, focus the new tile for retry. Keep New album
  above the scrolling grid. Show pins by most recent pin first, then other
  albums by newest creation first, with
  square covers, names and photo counts. Use two or three columns depending
  on panel space, up to a 480px panel. Selecting a tile adds photos directly.
  While the grid code or first page loads, reserve one row matching the
  responsive covers and captions. Use 60dvh only as the scrolling limit,
  not as the initial height for short lists.
  Resolve the toolbar offset before mounting the morph frame, so the first
  opening uses the same layout measurements as subsequent openings.
  The viewer enables this for desktop sidebars; narrow-screen modal details
  do not shift its toolbar, so retain the existing viewport-edge placement.
  Album edit and delete dialogs reuse the same components: album
  list actions explicitly use the Shell bar, while album-detail actions retain
  their toolbar origin and align with its actual bounds when filters shift it.
  Defer album-list refresh until the delete panel has
  morphed closed. Source-directory selection and source removal also use the
  Shell bar, as do Explore person editors, task center maintenance confirmations
  and the confirmation for clearing face data in Settings.
  Person details use the toolbar instead; viewer edits stay within the viewer.
  Refresh Explore after the closing morph so removing a person cannot interrupt it.
  Shell panels expand upward from the actual center of the Shell bar and
  return there on dismissal, including the filter's Add person dialog. Measure
  the bar before mounting the frame and track it as the viewport or dock
  changes. Keep wide panels within the available space on both sides.
  Keep `layoutScroll` on the fixed Shell and its dialog frame so both use
  viewport coordinates after document scrolling.
  Reserve the Add person result list's height during loading so incoming
  results do not shift the panel mid-morph.
- The Shell bar is only a visual origin. Radix owns the independent dialog,
  modal semantics and focus handling; dialog controls are never navigation items.
- Fade and inert the Shell navigation content while its panel is expanded.
  Fade navigation content back during the closing morph. Preserve navigation
  bounds and restore focus to the initiating page button, not to the bar.
  If a removed row no longer exists, focus the source-list heading.
- Clear inherited morph origins inside dialog content. Nested confirmations use
  normal modal presentation, not a second Shell takeover. An intentionally nested
  `ActionToolbar` can still establish its own local origin.
- Source-parent replacement is a second step inside the directory picker's
  existing Shell dialog, not a nested dialog. Keep the same morph surface and
  modal while changing steps. Focus the confirmation heading on entry; Cancel,
  Escape, and dismiss return to the selected directory and its add button.
  Failed saves stay on confirmation; successful saves close back to Shell
  without switching to the directory step during the closing animation.
- Shared morph bodies scroll internally on short screens and preserve content
  proportions. Keep both `layout` and `layoutRoot` on fixed morph frames.
  The Shell uses a stable viewport `layoutRoot`, with `layout` on its dock and
  bar so integrated search can grow upward. Multi-step dialogs use `morphResize` to move the projection root
  to a stable viewport wrapper and animate frame and surface with the same
  transition, so step height changes stay anchored. Do not enable it on toolbar
  dialogs that need to remain still through unrelated page-scroll changes.
  Keep position correction for the toolbar body during the morph,
  but skip layout snapshots during ordinary content updates so document scroll
  changes do not animate the fixed content. Respect reduced motion without
  replacing modal semantics.

## Confirmed Functional Exceptions

- Photo size, spacing, and corners are independent, persisted user preferences,
  not application-control tokens. Do not force them onto the UI radius or
  spacing scale. Viewer transitions must continue to respect the source photo's
  actual radius and crop.
  Inset the photo selection control as the corner radius grows so the circle
  remains visible and clickable without changing the tile's crop or dimensions.
  Keep the preview's corners rounded during selection. Inset selected previews
  by 12px on all sides, capped at 10% of the shorter edge. Scale uniformly
  and crop only the excess on the short axis. Give the selected image a minimum
  visible radius of 6px after scaling, without changing the tile background or
  unselected corners. Keep fit-grid photos uncropped.
  Animate only selection changes near the viewport. Apply initial album
  membership and layout-driven crop changes immediately, including during
  picker opening and resizing. Keep the tile and its controls fixed.
  In selection mode, place a 32px Maximize2 action at the bottom right,
  outside the scaling layer and inset for the same corners. Reveal it on
  hover or keyboard focus and keep it visible on touch devices.
- The photo viewer intentionally uses a local dark theme, independently of the
  app theme. Keep its nested portals in that scope and do not overwrite the
  user's saved application theme.

### Viewer Controls

- While selecting, place a stable-width toggle first in the viewer toolbar.
  Show a circle or checked circle with a text label. On compact screens, show
  only the icon. Expand left and fade in on entry unless motion
  is reduced. Keep single-photo actions available. Show the selected count
  beside Back, or beside the bottom counter on compact screens. Format selection
  counts consistently within each language: `2 selected` or `2 faces selected`
  in English, `已选择：2` or `已选择：2 张人脸` in Chinese.
- A filled heart indicates a favorite without a persistent button background.
  Keep the selected background on Info while its panel is open.
- In the album viewer, owners and editors can use More → Set as cover for
  the displayed photo. Show a disabled Current cover item if already set.

- Use a back arrow to return to the originating photo collection, preserving
  the existing exit transition, URL behavior, and thumbnail focus restoration.
- Resolve the return target by displayed photo ID, including selection previews.
  Measure the tile and its crop independently of image readiness. If the grid
  thumbnail is still decoding, show the viewer's decoded still until it is ready.
  Pause automatic gallery pagination behind the viewer and remeasure the
  target if an in-flight page changes the layout during exit. Follow the
  photo inside the picker or expanded map list without scrolling ancestors,
  moving the map or expanding a collapsed panel.
- Fade the gallery header controls, scrim and Shell dock out over 120ms on
  viewer entry. Keep them hidden until the photo has returned to its tile,
  then fade them in over 150ms without moving the grid. Skip fades with
  reduced motion.
- Keep the fullscreen container's dimensions in sync with the viewport without
  CSS transitions, so rapid resizing cannot expose the underlying gallery.
  Animate the image and backdrop opacity independently.
- While browsing, fit the image directly to the preview area as the details
  sidebar animates. Reserve the image's geometric transition for the
  thumbnail-to-viewer and viewer-to-thumbnail motions.
  Limit the unscaled transition layer to 1000 CSS pixels on its longest edge
  and compensate in the transform. Do not limit the fitted or zoomed preview.
  Remove the underlying thumbnail after the higher-resolution image finishes
  fading in; keeping both layers painted can leak thumbnail colors through
  fractional image edges during sidebar resizing.
  Composite the fitted photo separately from the backdrop so moving its edges
  leaves both gutters clear throughout the transition.
- On fine-pointer, hover-capable devices, use the outer 18% of the preview
  on each side (at most 280px per side). Hover reveals the arrow without
  navigating; clicking anywhere in the zone navigates once. When zoomed or
  on touchscreens, disable the edge hit zones but keep the arrow buttons.
  At fit, a single horizontal touch swipe of at least 36px navigates one photo.
  Move the current and preloaded neighboring photo together under the finger.
  Complete the slide from the release position without a fade or a return to
  center first. Resist at either end and return on cancellation.
  A downward pull at fit moves the image and fades the backdrop. Dismiss only
  when vertical travel exceeds twice the horizontal travel and reaches 20% of
  preview height (capped at 120px). Otherwise return to fit. Skip drag motion
  with reduced motion. Upward drags do not open the side panel.
  Keep these pointer controls out of the Tab order; Left/Right keys provide
  keyboard navigation without revealing them.
  Omit previous on the first photo and next on the last; never wrap navigation.
  Keep these boundaries relative to the resized preview when details are open.
- On touch, a single tap on the preview toggles the header, arrows and counter.
  Keep loading and error feedback visible. A double tap zooms to 2× fit at the
  tap point or restores fit without toggling controls. Pinch around the moving
  midpoint from 1× to 5× fit. Once zoomed, one finger pans without changing
  photos or dismissing the viewer. Keep page gestures outside the preview intact.
- While selecting, including album picker and Trash previews, disable idle
  hiding but keep tap-to-hide. Restart the full idle timer when selection ends.
- With a fine pointer in ordinary browsing, fade the header in over 120ms and out over 350ms, after three seconds without
  pointer activity or an explicit action shortcut. Photo navigation
  and other key presses must not reveal it or reset that timer.
  Restore it on pointer activity and retain it while hovered, keyboard-focused,
  or its toolbar dialog is expanded. Initially focus the viewer itself so
  autofocus does not pin the header. Hidden controls remain keyboard reachable
  and reveal on focus.
- In the viewer, `I` toggles photo details, `Shift+D` downloads the displayed
  original outside the album picker and Trash, and `Delete` or `Backspace` opens the “Move to trash”
  confirmation, matching the gallery action. These actions wake the header and
  restart its idle timer. Ignore shortcuts while editing text, composing input,
  holding an unassigned modifier, repeating a held key, or waiting for the requested photo
  to become the displayed photo. Nested dialogs retain their own keyboard scope.
  Handle viewer Escape once: dismiss details first, then leave the preview on
  the next press. Holding Escape must not dismiss both layers.
- Keep fullscreen and zoom independent. Fullscreen includes the viewer's
  nested dialogs. At 1:1, center the largest decoded preview, allow panning
  without scrolling the gallery, and restore fit on photo navigation.
  Trackpad pinch zoom is relative to fit (1–5×) and anchored at the pointer.
  Center axes that fit and clamp panning on larger axes. Keep gesture handling
  inside the preview and leave the details panel and dialogs alone.
- Place the current/total photo count at the bottom center of the preview,
  following the header's exact visibility, focus/hover exceptions, and fades.
  Keep it inside the resized preview and above the bottom safe area.
- Show an icon-only loading indicator above the count at the bottom center,
  after 200ms of waiting, with localized text for screen readers. Share this
  indicator across pagination and image loading, keep it visible independently
  of header auto-hide, and remove it when waiting ends. Keep navigation chevrons
  unchanged; disable only the direction awaiting a page. Do not blank the
  current photo or block returning and closing.
- Number keys `1`–`5` set the displayed photo's rating; `0` clears it.
  Repeating the current value shows feedback without saving again.
  Reuse the details editor's save/cache behavior and pending
  protection. Update the rating optimistically, without a loading spinner;
  roll back only that photo's rating on failure and show a retryable error.
- Only rating shortcuts show a read-only five-star feedback pill in place of
  the count (five empty stars when cleared). Do not wake the header. Fade in
  over 120ms, then start a 350ms fade-out 1.5 seconds after the last accepted
  rating key. Remove it immediately on navigation; mouse activity neither
  starts nor extends it. Restore the count after the fade only if the header
  is visible. Keep late saves bound to their original photo and never restore
  expired feedback when a save completes. Skip fades for reduced motion.
- On non-hover or coarse-pointer devices, keep controls visible. Respect reduced
  motion and preserve the viewer's dark theme and glass/solid materials.

## Uploading Photos

- Open the native file picker from the upload action first. Cancelling it does
  not open a dialog or submit an upload. After files are selected, show their
  count and preselect the destination only if exactly one content source is
  configured. With multiple sources, leave the destination blank until the
  user selects one. Always require upload confirmation. Show loading, retryable
  settings errors, and a link to Sources when none are configured.
- Top-level upload confirmations morph from the Shell bar, including gallery
  actions, album Add photos, and file drops. Album upload closes the photo
  picker before opening the native file chooser, then resumes it with unsaved
  selection edits intact if file selection is cancelled or the upload dialog
  closes. Keep upload failures inside the dialog and preserve the selected
  files and destination so the user can retry.
- The photo list and album detail pages accept image files anywhere in the
  viewport and reuse the upload button's confirmation flow. Center the
  full-screen drag hint in the viewport regardless of scroll position or
  photo count. Prevent browser navigation on file drops, ignore non-file
  drags, and suspend drop-to-upload while a dialog, photo viewer, or upload
  submission is active. Reject non-images and folders with a clear message;
  keep the click-to-upload control for touch and keyboard users.

## Adding Existing Photos to an Album

- Start both album picker morphs on activation. Keep the dialog, title and
  actions available while loading the grid code and its first page in parallel.
  Do not fetch picker data before the user opens the dialog.
- Keep the entry named "Add photos" in the album toolbar and empty state, with
  local upload inside the picker rather than a separate album-page action.
  The toolbar entry uses an icon and the short label "Add" at `sm` and above,
  retaining the full "Add photos" tooltip and accessible name. Narrow screens
  use an accessible icon-only entry, like the library upload action.
  Reuse the photo list and selection preview, not the gallery page toolbar
  or global selection. The picker uses monthly groups, newest taken
  first, without changing `usePhotos` or saved browsing preferences. Read the
  existing layout, spacing, and corner preferences, but target 160px for both
  the picker grid and its loading skeleton, independent of the browsing size.
- Keep the local upload action outside the scrolling photo list. Close the
  picker before opening the native file chooser, then show the shared
  destination-confirmation dialog from the Shell with the current album ID.
  Cancelling file selection or upload returns to the picker without losing
  selection edits. Confirmed uploads are independent of saving or
  discarding those edits; do not show a separate explanatory hint in the picker.
  Keep the library's upload action and album file drops
  unchanged.
- Show the whole library incrementally, with existing members checked and
  editable. Fetch membership only for each loaded page. Maintain local changes
  across pages; save only additions/removals, never replace the whole album with
  the loaded selection. Save at most 1000 changed photos in one transaction.
- Treat the date, count and selection indicator as one pill-sized checkbox,
  not a full-row target. Reveal the indicator on hover or keyboard focus and
  keep it visible in selection mode. Show a minus for partial selection and
  a checkmark for full selection. Show the pill background only on hover.
  Inset the resting date by 16px on the first group of each row. Align later
  dates flush with their own group. Set the initial inset before first paint
  without animating from the default. Recalculate alignment only for headings
  in or near the viewport, regardless of the number of loaded groups.
  Revealed indicators always align with
  the first photo's selection indicator, including its corner inset. Group selection toggles
  only that group's loaded photos; later pages retain their original membership
  until explicitly edited. Group deselection still requires removal confirmation
  when saving changes to existing members.
- Keep the header and save controls outside the scrolling photo list. A wide
  picker opened from the toolbar retains the toolbar morph origin; its frame
  follows the toolbar's right edge and fits beside an open filter sidebar.
  The empty-album entry explicitly uses the
  Shell bar, expanding upward and restoring focus to its page trigger on
  dismissal. Panel size alone does not change the toolbar entry's origin.
  Discard and removal confirmations resize the same dialog to a compact
  step, keeping its original anchor. Focus the confirmation heading. Cancel,
  Escape and dismiss return to the picker with scroll, edits and focus intact.
  Failed removals stay on confirmation for retry. Discard or successful save
  closes directly to the original bar.
  Keep the picker's content grid item shrinkable (`min-width: 0`) so measured
  photo layouts cannot retain a previous wide viewport's intrinsic width.
  Validate resizing an already-open picker in both directions, including
  photo reflow and fully visible footer actions.
- Show addition/removal counts and "Reset changes", not "Clear selection".
  Put the counts and "Reset changes" on one row, hiding reset when there are no
  changes. Put the outline upload action at the lower left and Cancel/Save at
  the lower right; allow the action row to wrap on narrow screens.
  Saving with removals requires an explicit confirmation with the removal count
  and a reminder that library photos and original files are kept. Cancelling
  this confirmation preserves edits. Closing with unsaved edits requires a
  discard confirmation. Failed saves retain the edits and display an error.
- Preserve the current cover unless it is removed, in which case clear it.
  An album without a cover may use the first added photo. Refresh library views
  after the picker closes successfully.

## Context Side Panels

The [Places map](../product-specs/places.md) has a dedicated results list,
not a modal details panel: at widths below 1024px its handle can collapse,
partially reveal or expand the list without leaving the map. Support button
activation as well as dragging. Map pins are thumbnail hit areas, not
toolbar buttons. Limit geographic water and land colors to the map canvas.
Extend the map behind the standard full-width page header at every width.
Keep its shared scrim visible because only the results scroll. At 1024px
and above, extend the results scroll area behind the toolbar and dock. Show the area or
cluster count in the toolbar, keeping overall coverage below the page title.
Use this count as the wide toggle for the 320px list. Slide the list out
to the right while the map fills the space. On crossing 1024px, fade the list
in from its new edge without scaling thumbnails. Keep wide visibility and
compact list height independent and skip motion for reduced motion.
When switching to a collapsed wide list, keep it hidden from the first frame
instead of replaying the manual collapse animation.
Keep the square map thumbnails independent of gallery preferences: use
square corners and a 2px gap. Match the gallery's top clearance under the
toolbar and keep 4px side gutters in the wide layout. Below 1024px, let the
list reach both sides and the bottom of the viewport. At all widths, let the
last photo row scroll flush to the bottom. Reserve dock clearance only for
the collapsed handle and the load-more button. Both layouts share a ghost trigger with a
middle dot and muted count at the label's font size. Use horizontal chevrons
in the wide toolbar and vertical ones in the centered compact handle.
Keep hover and focus feedback around the label while the full row accepts
taps and drags. Slide the boundary without scaling thumbnails. Rotate the
trailing chevron down when fully expanded and back up otherwise. Skip both
transitions when reduced motion is requested.
Show a keyboard focus ring, not a persistent outline after pointer activation.

- Filters and viewer details share `ResponsiveSidePanel`. At 1024px and above,
  use a non-modal, full-height 320px right sidebar with an animated width.
  The content, title and toolbar make room together without scaling.
  Below 640px, use a full-screen modal Sheet; at 640–1023px, use a 384px drawer.
  Keep a fixed title and internal close control, independent content scrolling,
  safe-area padding, and focus restoration to the toolbar trigger.
- Keep open gallery filters inactive while viewing a photo. Resizing below
  1024px must not open their modal Sheet until the viewer exits.
- Slide restored desktop details in from the right. Reserve the sidebar width
  from the first frame so the opening photo has a stable destination. Do not
  replay the entrance when navigating between photos.
- Viewer details use tabular digits only for numeric metadata and an
  edge-to-edge location preview. Show modification time and preview dimensions
  inline with the other fields, without a disclosure.
  Link capture time, camera and location values directly with a shared hover
  and focus background. Keep the map preview directly accessible and rating
  and tag controls editable in place. Preserve the viewer-local dark
  material when portaled into a mobile Sheet. Keep the image and navigation
  inside the resized preview area. Escape closes details before closing the
  viewer; nested dialogs dismiss independently.

## Photo Filters

- Library and album galleries and the map share the toolbar filter toggle,
  its active count, F (toggle), R (reset), and the context side panel.
  Keep the time rail at the photo content's right edge throughout the transition.
  Filtering does not morph or hide the toolbar. Hide the filter toggle in
  selection mode at every viewport width; clear selection to access it again.
- Order collapsible sections as organization, camera, image, capture date, then map.
  Open all groups with active filters when the panel opens. If there are no
  filters, open only organization. Allow manual collapse while filtering.
  Animate chevron rotation as in the album date section unless motion is reduced.
  Date range endpoints share a row when at least 15rem is available and stack
  below that. Include both [local photo dates](../product-specs/time.md).
  Omit a global time zone label. Keep ISO ranges, but no import/modified dates, metadata-presence,
  file-path or album-membership filters in the UI or API.
- Separate filter groups only between sections, with 12px of space on either
  side of each separator, including when collapsed. Align expanded content to
  the trigger's 12px horizontal inset and leave 12px below the header.
  Keep group titles at the default 14px medium button typography. Expanded
  option content uses `text-sm` (14px), including labels, control text, values,
  and feedback. Editable text and search inputs retain the shared 16px size
  below `md`; date controls stay compact. Retain existing control hit areas and icon sizes. Use muted
  foreground for field labels except when they indicate a validation error.
- Preserve sorting and date grouping as a separate toolbar dialog with its
  existing toolbar morph. Use multiple-selection ToggleGroups for orientation,
  camera make and model. Direction buttons use their natural content width.
  List actual camera brands from the full current library or album, independently
  of active filters; no text search. Only show model choices after selecting
  brands, using the union of those brands' models. When brands change, clear
  only selected models no longer belonging to any selected brand.
  An empty selection
  is unrestricted; values within one field are ORed and different fields ANDed.
  Send repeated query parameters and match complete camera values, not substrings.
- Apply non-slider controls immediately and commit slider ranges when the
  interaction completes. Validate ranges visibly; invalid edits retain the last
  valid results. Filter the server-side list, total and time index together.
  Never filter only loaded photos.
- Keep ISO, shutter and aperture ranges in the camera group as shadcn dual-thumb
  Sliders. Use sorted distinct positive values from the full library or current
  album, not fixed photography stops or the currently filtered subset. Positions
  represent indices into those values, so small exposures remain selectable.
  Add an explicit unrestricted stop at each end, separate from the lowest and
  highest numeric stops. Follow the official Controlled example: a header row
  with `FieldLabel` on the left and the live range on the right, followed by the
  slider, all inside the existing `Field` and `FieldGroup`. Keep errors in that
  field, omit the redundant shutter explanation, and use 28px spacing between
  the three exposure fields. Show a single "Any" when both bounds are unrestricted,
  including after resetting; otherwise show the live bounds during dragging.
  Reduce the summary to one value when the thumbs coincide.
  The shared Slider uses the current official demo's 4px track, 12px thumb and
  expanded invisible thumb hit area instead of the older new-york dimensions.
  Omit fixed endpoint captions and
  custom thumb-following labels: the current shadcn/Radix Slider does not provide
  built-in value-label collision handling. Returning both thumbs to the ends
  clears the filter and includes unknown values. Use controlled `value` and
  `onValueChange` for live positions and text, but apply filters only through
  `onValueCommit`. Preserve thumb focus across commits.
  Label each thumb and expose its actual value to assistive technology.
  Empty fields show an explanation instead of a fabricated range; a single
  actual value remains selectable between the unrestricted endpoints. Keep date
  inputs unchanged.
  Shutter values run from shorter to longer exposure.
  Viewer details display reciprocal shutter speeds where exact, otherwise
  decimal seconds, and aperture as `f/2.8`. Missing values use the existing dash.
  Group aperture, shutter and ISO in that order on one compact horizontal row,
  each with a muted icon and its value, separated by vertical Separators.
  Retain localized screen-reader labels and hover titles without visible headings.
  Use a Sun icon for ISO. Keep the row content-sized and left-aligned, and format
  aperture with at most two decimal places without trailing zeros. Do not shrink
  or break individual values; on exceptionally narrow layouts wrap whole items.
- Show matching photo totals. Show the count of changed filter groups inline
  beside the toolbar filter icon, like the task pill's count, not in a corner badge.
  Multiple changed fields in one group count once. Show a group's reset action
  beside its collapsible trigger only while that group is changed, including
  while collapsed. Provide a global reset as well; resetting
  filters does not reset sorting, grouping or photo appearance.
- Filters belong to the current gallery view, survive closing the sidebar, and
  reset when leaving it. Clear photo selection on filter changes. Use a dedicated
  no-matches state, distinct from an empty library or a failed request.
- Organization filters share one active-group count. Ratings use five stars and
  an adjacent comparison button cycling At least (default), Equals, and At most.
  Clicking the selected star removes the rating restriction; there is no Unrated
  option. Comparisons exclude unrated photos and expand to the existing exact-value
  API filter, including for totals and timelines. A comparison without a selected
  star does not count as an active filter. Tag IDs support Any/All matching (Any by
  default); show the matching switch only for two or more selected tags.
  No tags is mutually exclusive with selected tags. List tag candidates without
  a search input, scoped to the library/album independently of active photo filters.
  Keep candidates in server list order when selecting, deselecting, or resetting;
  resolving selected names must not move selected candidates to the front.
  Resolve selected tags separately so pagination/search never loses their
  labels. Explain when a server-deleted tag is removed from the filter draft.

## Photo Organization

- With favorite indicators enabled, show a filled white heart at the bottom
  left of favorited gallery tiles. Fine pointers reveal an empty heart on
  hover or keyboard focus. Keep the marker read-only on touch and during
  selection. Move animation badges to the top right to avoid overlap.

- Show editable ratings and tags above the flat metadata list in viewer details.
  Use five stars with accessible numeric labels; clicking the current rating
  clears it immediately. Do not show separate Unrated or Clear rating buttons.
  Keep keyboard arrows within the rating/tag control rather than changing photos.
  Tags show the photo's assigned tags using the shared 12px secondary `TagChip`
  used by tag management, with a separate accessible remove button followed by
  the add icon.
  In viewer details outside selection mode, link the tag name to `/tags/:tagId`,
  regardless of the originating album or filters. Keep removal
  separate from navigation, and let browser Back return to the original photo.
  Tag names in single- and multi-photo editing dialogs do not navigate.
  Reveal the remove button on hover or focus for fine pointers; keep it visible
  on touch and narrow screens. Use 24px buttons on wide hover-capable screens and
  36px buttons otherwise. Keep assigned badges in association-time order, not
  popularity order;
  use tag ID as a stable tie-breaker for the existing second-precision timestamps.
  Pending bulk selections follow the user's selection order, independently of
  candidate or name-lookup ordering. Clicking the plus icon reveals a search input
  with a placeholder and accessible
  name, not a separate visible label. Use the official shadcn Combobox for tag
  search and selection, while keeping assigned and pending `TagChip` badges
  outside the input. Its Radix registry implementation uses Base UI internally;
  other primitives remain Radix. Focusing the input opens a scrollable
  listbox of up to five most-used, unselected tags before typing. Exclude selected
  tags before applying the limit so recommendations can be replenished.
  Typing searches all tags with incremental loading, not just those five.
  Selecting a candidate or successfully creating a tag closes the listbox, clears
  the query, and keeps focus in the input; typing or activating the input reopens it.
  Render explicit creation as a keyboard-selectable option. Keep failed creation
  open with its query and error intact. Arrow keys highlight options while focus
  stays in the input; Enter selects, and Escape dismisses the suggestions.
  Keep the popup within the enclosing dialog when present, preserving its focus
  scope, local theme and material, and let Escape dismiss it
  before the containing panel. Selecting a result
  or removing a chip saves immediately. When no exact tag exists, offer explicit
  Create and select. Keep unrelated tags unchanged.
- Preserve the current preview when an edit removes it from the filtered gallery.
  Bind saves to the displayed photo ID, not an incoming image still decoding.
  Keep mutation errors visible and retryable; disable repeated submissions.
- Bulk dialogs open from More in the toolbar and freeze the selected IDs.
  Rating and tag editing for a single selected photo load its current values and
  reuse the details editor with immediate saves and a Done action that only
  closes the dialog. Disable Done and dismissal while saving; failed loads and
  saves are retryable, and failed optimistic rating changes roll back.
  Keep single-photo descriptions focused on the attribute being edited.
  For multiple photos, name the attribute, selected count, and confirmation step.
  Multi-photo tag edits and ratings require Apply. No default bulk rating is selected.
  Ratings use only the five stars, with no separate rating-clear buttons.
  For multiple photos, toggling the selected star off prepares an explicit clear,
  saved with Apply; for a single photo, toggling it off clears the rating immediately.
  Multi-photo tag operations are Add tags, Replace tags, and Clear tags.
  Add/Replace reuse 12px secondary badges with separate accessible remove buttons
  above an always-visible input with placeholder and focus-triggered candidate
  popover. Reveal remove buttons on hover or focus for fine pointers; keep them
  visible on touch and narrow screens, using 24px buttons on wide hover-capable
  screens and 36px buttons otherwise. Badges represent only the pending operation;
  do not prefill common tags. Both allow creating tags.
  Replace atomically assigns exactly the chosen nonempty tag set to every target.
  Replace and Clear explain the selected-photo count and destructive scope and
  require an explicitly labelled confirmation.
  Save failures keep edits; success closes the dialog and clears selection.
- Manage tags at `/settings/tags` in the Library group, with search, incremental
  loading, counts, creation and renaming. Show a wrapping collection of shared
  `TagChip` components. Link each tag name and count to `/tags/:tagId`.
  Detail pages keep the subject fixed through filter resets and offer management
  dialogs from toolbar More. Missing subjects must not show the full gallery.
  Place rename and delete directly to the right of the tag link, with no
  separator between the actions. On touch and narrow screens keep both actions
  visible with 36px hit areas. Use the shared `icon-xs` variant's 12px icons,
  with 24px buttons on wide hover-capable screens. On those screens reveal
  actions when the badge is hovered or focused, expanding their in-flow width
  with a gently eased CSS transition and slightly delayed fade-in.
  Tags may move or wrap as space changes; never cover adjacent tags or reserve
  an empty trailing gutter. Disable transitions for reduced motion.
  Keep actions open while moving the pointer or focus within the badge,
  including the path from its original position after wrapping, and allow
  Escape to dismiss them. Restore focus to the link after renaming.
  Keep actions open while moving the pointer or focus within the badge, and
  allow Escape to dismiss them. Restore focus to the link after renaming.
  Wrap long names; avoid full-width rows and separators. Reuse the placeholder-only
  tag search and focus-triggered popover from photo editing. Selecting a result fills the
  search and closes the popover so the tag's management actions are accessible.
  Offer creation in the popover when no exact tag exists, not a separate New tag
  button or dialog. Failed creation retains the search and shows the error.
  An empty search shows only the five most-used tags in the popover, without
  limiting the management collection below. Sort management/filter tag lists, search results, and
  recommendations by library-wide photo count descending, then normalized name
  and tag ID for stable ties. Album filters retain all tags used in that album
  and use the same library-wide ranking, not album-local popularity.
  Invalid nonempty creation drafts show a field error instead of a create action.
  Keep the shared name rules (NFC, trimmed, 1–64 UTF-16 code units), with no
  punctuation or emoji blacklist. Renaming keeps its dialog and shows a localized
  inline error for an existing name, preserving the draft for correction.
  Delete confirmation explains that all library
  associations are removed while photos/files are kept.

## Loading and progress

Follow the [loading and progress matrix](../product-specs/loading-and-progress.md).
Compose skeletons from muted shapes, pulsing the group once per two seconds
between 55% and full opacity. Keep the group static under reduced motion.
Reserve the space immediately and delay visible skeletons and inline spinners
by 200 ms. Use a 150 ms delay for action indicators, not for disabling the
action. Preserve the button label and size; replace a leading icon or center
the indicator over the original label. Keep optimistic rating controls silent.
Use native progress semantics for tasks, not for an upload without byte counts.

## Errors and notifications

Follow the [recovery and notification matrix](../product-specs/notifications-and-errors.md).
Use the shared illustrated layout for a blocking load or unavailable link,
not for a failed refresh with retained data. Use a primary pill with a left
arrow and text for 404 and search error recovery. Keep alerts neutral with a
semantic icon, wrapping description and optional pill action. Field errors
belong next to the control. Keep media retries inside the affected image or
viewer. Use the shared Sonner host for transient feedback outside dialogs,
never for task completion or individual thumbnail failures.
Center the stack 12px above the Dock, following its shift for the filter
panel. In the viewer, anchor above the counter and any preview feedback.
Use the shared material and a light shadow, a content-sized pill for short
notices and wrapping text with large rounded corners up to 420px wide.
Keep success and information neutral. Reserve semantic icons for problems,
use quiet pill actions and keep the close target inside the trailing edge.
Hint at queued notices without displaying their text or controls until expanded.
Use regular 14px text, medium actions and error titles, and muted 13px
descriptions. Keep the 14px close glyph inside a 32px target.
Enter with a 12px rise over 240ms and a 180ms fade. Exit with a shorter
6px drop over 160ms. When a notice changes, fade out the old text in 100ms
and fade in its replacement over 150ms. Only the current message determines
layout and is announced. Keep button press feedback subtle and disable motion
for reduced motion, including stack changes.
Keep the 5 KiB gzip budget per illustration including its dedicated styles.
Check layout shifts and frame timing, and preview both themes, materials,
languages and reduced motion in the development [Feedback Playground](../../apps/web/README.md).

## Empty States

Use the [empty state presentation matrix](../product-specs/empty-states.md)
to select artwork, a compact icon, inline text or a field fallback. The local
shadcn Empty adaptation uses real headings and wrapping actions without a
dashed frame. Pass an illustration for page results or a Lucide icon for
panels. Unavailable resources keep their text and recovery actions without
decorative artwork. Animate decorative SVG layers once, never the controls.

## Album List

Use a primary pill for the empty list's New album action, matching Upload
and Add photos in empty galleries. Settings is a secondary outline pill.
New album opens from the Shell bar here, but remains a ghost action with
a toolbar origin in the header. Use the shared responsive dialog footer
with outline Cancel and primary Save pills for album details. Retain the
draft on a title conflict. Both dialogs describe the 1–64 character title
limit. Align date fields and guidance to the trigger's 12px horizontal inset
with 12px below the header, as in the filter panel. Put date guidance, inputs and the editor's ghost capture-date
action inside an initially collapsed section. Resize the same panel when
toggling dates and summarize any valid date range when collapsed.
The optional start date determines the year,
falling back to creation time. Show dates on leads and in album details.
Only fill dates from photo capture metadata on explicit request; do not
persist suggestions until Save or overwrite dates when membership changes.

Use an auto-filling grid for regular albums, with a minimum cover width of
106px on narrow screens and 152px from the `sm` breakpoint. Use 12px gaps
in the album grid, pinned row and add-to-album picker. Remember the album
grouping preference locally, independently of photo grouping; default to year.
In groups of three or more, one showcase spans two columns and two rows,
with a wide cover when no cards fit alongside it. Keep smaller groups square.
Keep every album in the chronological grid, including featured albums. Show
all featured albums in the showcase most recently featured first, independently
of loaded grid pages and pinning. Switch to a newly featured album in its group.
When none are featured, prefer the first album with a cover, otherwise
the first album. Use a single showcase for the ungrouped view.
Alternate the lead cover left and right across eligible years, starting on the
left. In sparse rows, put the right lead directly after the small cards,
not against the viewport edge. Collapsing a year does not change the positions of the other covers.
Overlay title, count and dates on the cover. Never auto-advance. For multiple
slides show glass arrows on hover or focus (always on touch), accept horizontal
swipes and focused arrow keys, and keep the grid still. Slide the incoming
cover over the slower outgoing image, with a short delayed caption reveal.
Keep controls fixed and move the active marker between clickable dots
through five slides and a position counter above five. Respect reduced motion
and remember each group's active album for the current browsing session.
Keep the add-to-album picker uniform.
Give pinned albums a separate horizontally scrollable row of landscape
covers with titles and photo counts, most recently pinned first. Reserve
20px below the cards inside the scroll area for native overlay scrollbars
without increasing the gap to the grid. Label the
region for assistive technology without a visible heading or tinted container.
Keep them in their original year as well. Show existing pins without an
entrance animation on load. Expand or collapse the row and its spacing on
the first pin or last unpin. Fade individual shortcuts in place while
neighbors slide simultaneously without scaling covers. Keep a 12px gap
between settled cards. Skip transitions for reduced motion.

Year sections start expanded. Remember collapsed years locally across reloads.
Use a compact ghost pill around the persistent
chevron, normal-weight body-size year and localized album count. Keep the
rest of the row inert and the divider full width. Rotate the chevron unless
motion is reduced and use the shared Collapsible animation for the whole grid.
Label the last year's count as loaded while more pages may extend that year.
Keep the ungrouped grid free of year controls.

## Card interactions

- Regular album covers use a pin at bottom left and sparkles at bottom right
  for featured status. Reserve stars for ratings and hearts for favorites.
  Show glass markers only for active states, even on hover or focus.
  Use 12px icons in 26px circles inset 8px from the cover edges.
  Enable pinning and featuring through More. On fine pointers extend the
  hit area to 32px and show localized tooltips for removing the state.
  Keep touch markers read-only. Viewers can pin but cannot
  change featured status. Pickers and showcase links have no quick toggles.
- Album, person and city links share a 2px theme focus outline, inset for
  clipped showcases. Shade the cover by 6% on hover and 12% on press without
  scaling or moving it. Fade over 150ms unless reduced motion is requested.
  Keep circular portraits, `rounded-xl` city covers and `rounded-2xl` albums.
- Keep album and person menus visible on compact screens and touch devices.
  On wider fine-pointer screens reveal them on card hover or focus within,
  keep them visible while open, and prevent hidden controls intercepting clicks.
- Only the expandable task header responds to hover and press. Preserve the
  progress layer and independent history links. Static summaries and settings
  groups have no whole-card interaction. Material radios, album pickers and
  photo tiles retain their selection and preview behavior.

## Incremental Lists

- Keep each photo's BlurHash visible until the thumbnail can replace it at
  full opacity. Do not expose the tile background between the two.
- Photo galleries, album lists, and the album picker automatically request the
  next page when their bottom sentinel becomes visible or approaches the
  viewport. Use the shared InfiniteScroll component rather than a load-more
  button.
- Do not request another page while a query is fetching or after an error.
  Keep loaded items visible, show next-page loading and errors at the bottom,
  and require an explicit retry after a next-page failure.
- Continue loading while the sentinel remains visible, including when a page
  does not fill the viewport. Stop when pagination reports no next page.

### Photo Time Navigation

- The right-side gallery rail is independent of the date-grouping preference.
  Index all nonempty months in the current library or album, using the active
  sort field and direction. Position months by their photo offsets, with
  continuous movement inside each month rather than snapping to month ticks.
  A month label applies until the next month's boundary. Show fixed year ticks
  as four digits without a suffix, and suppress overlapping year labels.
- Keep the 1px track shadowless and subdued, especially over dark photos in
  light mode. Year ticks use a translucent backing without blur or elevation;
  keep the thumb and active date more prominent.
- Overlay the rail without reserving gallery space or changing photo sizes.
  Hide it at rest. For a mouse, reveal on right-edge hover, keyboard focus
  or fast scrolling (at least 75px at 0.7px/ms), fading out one second
  after fast scrolling stops. Extend the mouse activation area 64px inward.
  On touchscreens, reveal on scroll and hide 1.5 seconds after scrolling
  stops unless dragging or keyboard-focused. Only the visible thumb's
  40px target captures touch. The hidden rail and year ticks pass touches
  through to the gallery. Keep pointer capture until release or cancellation.
- Use one dynamic date label for hover/drag previews and the current scroll
  position, distinct from fixed year ticks. Anchor it at a constant small gap
  to the left of the track, not to the activation area's left edge. Reveal and
  hide with opacity only. During a touch drag, move the label above and to
  the left of the finger without moving the track.
- Hover and drag preview the continuous position; click, release, or keyboard
  navigation commits the jump. Fetch the destination and its neighboring pages,
  not the intervening library. Continue ordinary scrolling in both directions,
  preserving the visible photo when earlier pages are inserted. Do not show
  a separate browsing-start banner or reset action. Keep failures retryable.
- For [dates sharing a row](../product-specs/gallery.md), briefly highlight the
  destination date pill without moving it. Skip the fade for reduced motion.

## Settings Layout

- Keep settings in a shared nested layout with grouped category links:
  personal preferences, library-wide management and app information. Keep
  About last, without the library switcher.
- Use the existing shadcn Button with `asChild` for category links, the
  `secondary` variant for the current page, and `ghost` for other pages.
  Expose the current link with `aria-current="page"`.
- At the `sm` breakpoint (640px) and above, place category navigation to the left
  of the content, with an explicit expand/collapse IconButton. Default to an
  icon rail below `lg` and expanded navigation from `lg` up, retaining
  accessible link names and tooltips. Preserve the collapse state while
  navigating between settings pages. Keep the sidebar stationary during page
  scroll; on short screens the navigation scrolls independently beneath its toggle.
- Below 640px, `/settings` is the category index, not a row above the
  settings form. Category links open second-level pages with a back link to
  `/settings`; hide category navigation on these detail pages.
- Entering Settings from primary navigation starts at the top. Returning
  from a category restores its link and the previous index scroll position.
- Keep interface preferences at `/settings/appearance` and server directory
  settings at `/settings/sources`. Desktop `/settings` also shows interface
  preferences by default.
- Link to `/settings/libraries` from personal settings and the current library
  row in Account. On library settings, use the current name as an in-place
  switcher. Disable destinations without access to the page. Show a static name
  for a single library or a task detail. Omit the switcher on the index and personal
  appearance preferences. Show source labels, not server paths,
  in the library list. Everyone can switch or create libraries. Only owners see
  member and invitation controls for the current library. Group role changes,
  transfer and removal in each member's role menu. Show a new link
  only in its creation dialog, with a copy action and selectable fallback.
- In Libraries, show the default location for new libraries to system
  administrators even with a single writable location. Keep
  one responsive card per library, using the task card's rounded corners,
  header padding and muted leading icon. Put a success badge beside the current
  library title. Show up to four circular member initials,
  then a remaining count. Separate source folders with a divider above the member row so it
  sits directly above its expanded content. On the current owner's card the avatars and
  Members and invitations expand the same inline disclosure used for task
  history. Let adjacent cards keep their own height. The New library dialog
  morphs to directory selection and back without replacing its Shell surface
  or losing the draft. Each dismissal goes back one step. Use the same short
  source labels as Sources, including for administrators.
  Keep the member count in text. Link to `/settings/sources` from the current
  card and directly from the sidebar; the latter owns the active state. Source
  configuration requires a system administrator with an editor or owner role.
  Keep the default source switch checked and disabled.
- Material preview cards are left-aligned and capped at 14.5rem each. Keep both
  cards in one row, shrinking them equally to fit narrower content areas. Keep
  the border neutral and use a muted fill and the radio indicator for selection.
- Keep server-backed task history at `/settings/tasks`, with expandable
  cards for indexing, uploads and capture metadata on the left, and previews
  recognition and semantic indexing on the right. Always show all six cards with verb-first
  titles, independent of the tools disclosure. Scanning includes indexing, basic preview generation,
  and missing-file reconciliation, not deletion of originals.
  Cards show the newest active task when present, otherwise the latest historical
  result, including percentage and last update time even while collapsed.
  On entry, expand only cards whose displayed task is partial or failed.
  Background updates must not change the expansion state.
  Successful completion is 100%, including empty scans. Queued work and unknown
  totals remain indeterminate; percentages measure processing, not success.
  Never replace partial/failed status with success just because progress is 100%.
  Show the default Card shadow only while expanded. Place `rounded-2xl` cards
  in two independently expanding columns that share
  the available width equally. Wrap to one full-width column on narrow screens. All task
  cards show a water level only for determinate active tasks. Use compact
  title statuses, with warning for partial failures and destructive for
  failures. Show a single file count on success.
  For partial tasks, distinguish successful, failed and skipped files
  from cleanup-only warnings. Show the failed count if all files failed, but
  retain processed/total for interrupted tasks.
  Layer the percentage behind the text and above the water without reserving
  a separate row. Scale it continuously with the card between 4rem and 6rem,
  fade its left edge, and clip it at the full-width history divider without a gap. Use accessible
  status icons in the rows and omit 100% for every outcome, including failures.
  Fade the water level into the terminal result without replaying on page
  load. Keep each category's history heading visible while roughly four rows
  scroll internally, including pagination and retry controls.
- Show Start scan only on the current owner's library card. Group rename,
  delete and leave under More. Keep Scan all beside the individual
  source scans in content source settings. Place collapsible Maintenance
  tools below the task cards with a wrench on the trigger and text-only actions.
  Group scan and preview actions, capture
  metadata, and face recognition. Explain each full-library operation in its
  own confirmation rather than repeating descriptions below the controls.
- Keep the source switch and scan action visible. Group ignoring a directory
  and removing the source in the row's More menu. Use `text-xs` for scan times
  beneath `text-sm` paths.
- Expanded task categories contain a simple linked list of records, not nested
  disclosures. Each record opens `/settings/tasks/{taskId}` for counts, timestamps,
  and error information. Keep the task-center category selected on detail routes;
  the detail page's back link returns to the task center. Place its icon
  beside the detail title on desktop and in the settings header on mobile.
  Highlight the task ID and copy action together on hover or keyboard focus,
  using the same rounded background as photo group headings. Reveal the copy
  action in both states and keep it visible on touchscreens.
- Show active task count in a separate material pill to the right of Shell
  navigation. Both share a responsive dock, not a navigation surface. The task
  pill itself morphs upward into a modal; navigation is not its visual origin.
  Hide the pill only when idle with no unread results, retaining an open dialog through completion and its
  closing animation. Restore focus to navigation if the task trigger disappears.
  Status-fetch failures keep a retryable task entry visible; never imply idle.
  On small screens the pill shows only its icon; its accessible name retains
  the task count so translated navigation labels do not overflow the viewport.
  The dialog contains compact linked rows with task type, ID, status and
  running progress. Keep timestamps and counts in the details.
  Successful unread results use a green check, partial failures a warning, and
  failures an error icon; failure indications take priority over concurrent work.
  New results remain on this device across reloads until the user views them.
  Show newest first within active work and within results. Auto-acknowledge
  displayed successes and cancellations. Require explicit acknowledgement for
  partial and failed results in the panel or on their detail page. The first activity
  snapshot establishes a baseline and does not replay historical results.
  Closing never deletes server history or cancels background work.
- Give each settings section one primary action at most. Use outline for
  secondary operations (including scans) and ghost for navigation and tools.
- Order Library links as Sources, Task center, AI models, Map, Tags,
  Dashboard (`/settings/overview`). Keep AI models at `/settings/people`, with
  Face recognition and Semantic understanding tabs instead of stacked cards.
  Open Face recognition by default and retain the model selection across tab changes.
  Wrap underlined AI tabs to the available width without an enclosing settings frame.
  Size outline model toggles to their labels. Expand the selected toggle to
  reveal a green check before its label, respecting reduced motion.
  Explain disabling, uninstalling and clearing data in their confirmation dialogs.
  For clearing face data, resetting the semantic index or emptying the entire trash, enable confirmation
  only after the preview succeeds and the input matches `DELETE` exactly.
  Allow paste and discard the input when the dialog closes.
  Use text for model preparation
  and processed photo counts. Keep scan progress bars in Task center.
  Use the same illustrated setup, offline file dialog and status layout for
  semantic search. Show release source and size before an administrator owner
  downloads. Show installation percentage and cancel while downloading.
  Use one search field, with removable place, date, person and rating filters
  above the grid. When semantic search is enabled, show the default action
  first and offer keyword-only and visual-only shortcuts in suggestions, not
  a mode toggle. Show keyword matches above a separate visual group.
  Keep visual results in relevance order without date grouping, timeline
  rail or date sort controls. When weaker results are available, offer an
  explicit expansion beside the count even if no strong result matched.
  Label the expanded results and provide a return to strong matches.
  Map (`/settings/map`) starts with a description. For administrator owners,
  use the same top-level tabs as AI models: Map source (personal selection
  and server basemaps) and Administrative boundaries. Do not repeat the
  boundary title inside its panel. Wrap long attributions in the text column
  while keeping package actions aligned to the right of the name.
  Other members see just the personal selector. Reuse the face model selector's
  wrapping outline toggles and selected checkmark. Preserve the source selection
  and online provider draft across tab changes.
  Describe the affected views in the page introduction. Explain the selected
  source's capabilities and limits beside the selector. Show the effective
  basemap separately, including fallback and pending online consent. Avoid
  repeating the offline package heading and instructions below the selector.
  Require explicit confirmation of the displayed host before activating an
  online provider. Show basemap management only for Offline map or a direct
  Dashboard management link, which must not change the selected source.
  Show installed packages inline and use a searchable combobox for downloads.
  Each tab links to Dashboard storage usage and accepts only its own file format.
  Keep transfer progress visible across tabs and source changes.
  Use the AI offline setup dialog pattern for file selection,
  attribution and explicit upload. Show
  source, version, size and checksum before confirming a download. Picking
  a file is not consent to upload it.
  Match static Dashboard cards to collapsed task cards: `rounded-2xl`,
  a border, 20px insets and no shadow. Use task-style disclosure and expanded
  shadows for Storage usage and Library health only, in independent columns
  when space permits. Both start collapsed except when linking to map storage.
  Lead with four borderless links to photos, albums, personal favorites and
  people. Use four columns when space allows and two otherwise. Show monthly
  additions in the viewer's time zone, the share of visible photos in at least
  one album, the personal favorite share and named people. Fetch aggregate
  counts rather than lists. Keep loading and errors distinct from zero.
  Show the last 365 local calendar days of visible photos using the same
  capture-date fallback as the timeline. Keep empty dates in the grid and
  expose exact counts by touch and keyboard, independently of shade.
  Below the calendar, rank camera models by visible photo count. Omit this
  card when no model is recorded. Use trackless bars and percentages based
  only on photos with a model, show the top three initially, and link each
  model to its filtered search. Keep the rest behind a disclosure.
  Only administrator owners see Storage usage (including the indexed disk
  file count in its details) and Library health. The storage ring shows
  originals and library preview references, not disk capacity. Load shared
  model and map totals only on expansion. Show duplicate counts and estimated
  reclaimable bytes in Library health, with total redundant bytes and management
  on expansion. A clean result applies only to duplicates. Show server preview
  estimates after deduplication and omit zero savings and the redundant
  all-library reference total. Refresh
  both sections together and link back to the respective management pages.
  Open duplicate selection and disk confirmation on `/settings/overview/duplicates`,
  keeping Dashboard active and returning there from the detail page.

## DayR Materials

- Reuse `.glass` for floating pills, round controls and badges, and
  `.material-surface` for panels, menus, tooltips, the timeline date preview,
  toasts and combobox popups. Both share the fill, blur and theme border.
  Use `shadow-sm` for transient overlays and none for resting bars and docked
  panels. Morph panels add a persistent 1px outer ring in the material
  border color without changing layout. Ordinary dialogs do not add this ring.
  Keep the Shell's distinct 2px search focus ring and task status rings.
- For the Shell, task pill, timeline grouping control and action toolbars,
  use a 44px visible bar with 36px controls, 4px gaps and a 4px
  inset including the border. Motion wrappers retain their transparent
  measurement border. Selected navigation and grouping labels use medium
  weight; hover must not obscure selection. Both themes use a fine border
  without a drop shadow. Keep focus and task status rings.
- Respect the user's glass/solid preference, including preview cards that show
  each material independently.
- Use one backdrop scrim on every sticky page header, including Explore and
  Settings, regardless of material. Do not layer another scrim on section
  headings or the settings sidebar. Keep it strongest behind the title and back action, taper to a
  faint tint on the right and fade out below the header. Ramp its strength over
  the first 36px of scroll; with reduced motion, show it immediately after
  scrolling. Leave it clear at the top and on short pages. Fade the scrim and
  controls in sync, not their parent, so blur can sample the content throughout.
- For changes to these surfaces, check both glass and solid materials, including
  the viewer's local dark theme and nested overlays. Exercise toolbar-to-panel
  transitions when changing their geometry.
- Photo details pair each file name with its muted, source-relative directory.
  Show a single file as labeled fields with a single-line truncated filename.
  For multiple copies, preserve duplicate
  names and show the first three pairs with a disclosure for additional files.
  Use a single source › folders › filename row for each copy, including in
  confirmations, history and retries. Truncate long labels before the copy
  button and center checkboxes on the first line, not on expanded details.
  Prefix folders with the [source name](../product-specs/content-sources.md#storage-locations-and-names).
  Hover or keyboard focus shows the full path in a tooltip without reflow;
  activating the location toggles an inline path. Only the location row
  offers a copy button, which copies the full path including the file name.
