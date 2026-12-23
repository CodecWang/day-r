# Design Tokens

This document records DayR's theme configuration and extensions only.
For standard token meanings, mappings, and usage, follow
[shadcn/ui theming](https://ui.shadcn.com/docs/theming) and the shadcn skill.

## Project Configuration

[global.css](../../apps/web/src/app/global.css) is the source of truth for theme
values and their Tailwind CSS v4 mappings. Keep values there, not in this
document or a parallel theme file.
Keep page- and component-specific selectors and keyframes in colocated CSS
Modules rather than registering them as global theme utilities.

The core light/dark palette and radius scale follow the
[shadcn/ui Neutral defaults](https://ui.shadcn.com/docs/theming#default-theme-css).
[components.json](../../apps/web/components.json) configures `new-york`,
`neutral`, CSS variables, and Lucide icons. The project does not currently
define the unused chart and sidebar theme tokens.

DayR's shape overrides, accepted numeric Motion radii, and user-controlled
photo appearance are defined in the [component guidelines](./component-guidelines.md),
not by modifying the upstream radius scale.

## Project Extensions

These are application behavior, not shadcn/ui default tokens:

| Extension | Purpose |
| --- | --- |
| `--material-background` | Surface fill for the selected glass/solid material |
| `--material-border` | Shared edge for both materials: 8% black in light, 12% white in dark |
| `--field-edge` | Resting field borders, unchecked switch tracks and inset choice outlines, independent of structural borders |
| `--destructive-ink` | Error text and destructive menu labels, adjusted for the surface underneath |
| `--destructive-fill` | Destructive button background; hover and pressed fills darken it without making it translucent |
| `.choice-control` | Neutral hover, selected inset outline and press states for layout choices and outlined toggles |
| `--material-backdrop` | Material-specific backdrop filtering |
| `.glass` | Shared material plus pill shape, 1px border and padding, without a drop shadow |
| `--bar-shadow` | Optional light (12%) and dark (32%) shadow presets for the navigation playground |
| `--shell-bottom`, `--shell-clearance`, `--shell-gutter` | Safe bottom offset, height reserved above the dock, and symmetric horizontal clearance for the dock and compact notices |
| `.bar-controls` | Resting bar hover, selection and press feedback via `--bar-hover`, `--bar-selected` and `--bar-pressed` |
| `.material-surface` | Shared material appearance without prescribing shape |
| `--background-light` / `--background-dark` | Browser chrome color hints when viewer and app themes differ |
| `data-browser-theme` | Browser color-scheme and page background during viewer lifetime; the Shell keeps the app background underneath the viewer |
| `--success` / `--warning` | Theme-aware success and partial-failure icons, text, and task-pill rings; errors use `--destructive` |

Use the existing material classes and `data-material` mechanism rather than
reimplementing transparency or blur. Keep browser hint colors aligned with
the corresponding theme backgrounds if the palette changes; they cannot simply
reference the active background when the viewer and app themes differ.

Use `border-field-edge` for outlined fields in both themes and materials.
Maintain at least 3:1 contrast against the composited surface, with stronger
focus indicators and quieter dividers. Keep `--material-border` separate.
Inside light glass surfaces, `--input`, `--ring` and `--border` also use
translucent edges instead of the page's fixed grays. Solid surfaces and
dark scopes retain their normal fill and divider tokens.

Check regular-size text against its composited background at 4.5:1 or better,
including errors and highlighted menu items. Glass adjusts secondary and error
text locally for both dark and bright backdrops. Keep icon/status colors
separate from button fills. Verify switch tracks and keyboard indicators at
3:1 or better against the surrounding surface.

## Purpose-Specific Colors

Photo scrims and decorative material previews may use literal colors for their
specific purpose. They are not reusable application theme colors.

## Additional Overrides

No DayR-specific typography or spacing token scale is defined. Follow upstream
and existing shared components. Record only deliberate project additions here,
with their purpose; keep their values in `global.css`.
