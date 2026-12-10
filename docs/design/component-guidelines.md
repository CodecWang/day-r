# Component Guidelines

This document records only DayR-specific additions and exceptions to
[shadcn/ui](https://ui.shadcn.com/docs/components). Otherwise, follow the official
documentation and shadcn skill, using APIs supported by the installed component
source. Upstream documentation changes do not automatically update local code.

See the [design principles](./design-principles.md) for product direction and
[design tokens](./design-tokens.md) for theme configuration and extensions.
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
An expanded toolbar panel is a dialog surface, not a pill-shaped action bar.

Keep photo-selection actions in the sticky `ActionToolbar`, not in conditional
rows above the photo list. In albums, show "Set as cover" only for a single
selected photo. On small screens, keep add-to-album and clear-selection actions
visible and collect select-all, cover, remove, and delete in the toolbar's
overflow menu without reducing their hit areas.

### Accepted Motion Exceptions

Numeric radii on the existing animated surfaces are accepted exceptions:

- [ActionToolbar](../../apps/web/src/components/ui/action-toolbar.tsx) uses an
  inline `borderRadius: 24` on its visible shared-layout surface. Retain it for
  the current Motion implementation; it is not a defect to remove merely
  because the wrapper and `.glass` class use `rounded-full`.
- **Provisional:** [DialogContent](../../apps/web/src/components/ui/dialog.tsx)
  uses an inline `borderRadius: 32` for toolbar-morph panels. Retain this value
  for now and revisit it with the dialog design.

These values apply to the existing Motion surfaces, not to all animated
elements. They are implementation exceptions, not new global radius tokens.
Changes must preserve shared-layout scale correction, the resting shape, and
open/close transitions without stretching content.
Keep toolbar-panel dismiss controls anchored to the fixed dialog frame, outside
the morphing surface and scrolling body, so transforms and scrolling cannot
change their positioning reference.
On dismissal, overlap the toolbar content fade-in with the surface shrinking
back. Drive content visibility from the dialog's open state, not its eventual
unmount, and skip the fade delay when reduced motion is requested.

## Confirmed Functional Exceptions

- Photo size, spacing, and corners are independent, persisted user preferences,
  not application-control tokens. Do not force them onto the UI radius or
  spacing scale. Viewer transitions must continue to respect the source photo's
  actual radius and crop.
- The photo viewer intentionally uses a local dark theme, independently of the
  app theme. Keep its nested portals in that scope and do not overwrite the
  user's saved application theme.

## DayR Materials

- Reuse `.glass` for existing floating pill bars and `.material-surface` for
  existing material-aware panels. Do not duplicate their blur or color values.
- Respect the user's glass/solid preference, including preview cards that show
  each material independently.
- For changes to these surfaces, check both glass and solid materials, including
  the viewer's local dark theme and nested overlays. Exercise toolbar-to-panel
  transitions when changing their geometry.
