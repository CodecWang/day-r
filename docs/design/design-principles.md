# Design Principles

DayR is an everyday photo library. Its interface should help people browse,
organize, and view photos without competing with the photos themselves.
The intended experience is content-first, calm, immersive, and predictable.

These principles guide design decisions; they do not prescribe a new visual
theme or claim that every existing screen already satisfies them. Use the
[design tokens](./design-tokens.md) for styling foundations and the
[component guidelines](./component-guidelines.md) for concrete component rules
and known implementation gaps.

## 1. Photos Lead; Chrome Supports

Give the photo collection and the current image visual priority.

- Use the available canvas for browsing rather than enclosing every group in
  decorative cards or adding navigation that does not serve the current task.
- Keep headers and controls visually quiet. Use contrast, hierarchy, and
  placement before adding decoration.
- Keep viewing immersive; show metadata and secondary controls when needed
  rather than making them permanent competitors to the image.
- Respect the chosen crop and layout mode. Do not silently crop photos for
  decorative consistency when the user has chosen to see the whole image.

## 2. Be Restrained, Not Indistinct

A calm interface must still make content, actions, and states easy to identify.

- Start with the existing neutral palette and semantic colors. Reserve visual
  emphasis for meaningful actions, selection, and feedback.
- Use material and elevation to separate floating controls from content, not
  as decoration on every surface.
- Glass is an optional presentation, not a requirement for comprehension.
  The solid material must remain equally usable.
- Prefer a clear label or visible state over relying on subtle opacity,
  blur, or color alone.

## 3. Keep Actions Contextual and Discoverable

Show relevant controls near the task they affect without overwhelming browsing.

- Distinguish navigation, actions on the current view, and actions on selected
  photos. Make selection mode and its scope apparent.
- Group related actions and progressively disclose secondary options.
  Avoid exposing every configuration control at once.
- A compact interface must not depend on hover alone. Keep actions accessible
  through keyboard focus and touch, with understandable names.
- When a panel opens, preserve a clear relationship to its trigger and an
  obvious way to dismiss it.

## 4. Consistency Means Shared Meaning

The same role should look and behave the same across the library, albums,
settings, and viewer.

- Reuse shared components, semantic tokens, and established interaction
  patterns before creating local variants.
- Unify by role, not by making every shape identical. Floating controls,
  content panels, photos, and fullscreen surfaces have different purposes.
- Treat user-adjustable photo appearance separately from application chrome.
- Introduce a new pattern only when an existing one cannot clearly serve the
  task, and document the reason and intended scope.

## 5. Motion Explains Change

Animation should communicate origin, destination, and continuity, not delay work.

- Use transitions to connect a thumbnail to its viewer or an action bar to its
  panel. Do not invent an origin when there is none.
- Keep text, controls, and image proportions stable during transformations.
- Preserve orientation and focus when closing or returning to the collection.
- Respect reduced-motion preferences. State changes and navigation must remain
  understandable without animated movement.

## 6. Adapt Without Losing Capability

The experience should remain usable across viewport sizes, input methods,
themes, and supported languages.

- Adapt layout and action presentation to available space instead of merely
  shrinking the desktop interface.
- Keep important actions reachable on small screens; avoid clipping controls
  or requiring hover to reveal them.
- Preserve readable contrast, visible keyboard focus, accessible names, and
  semantic interaction behavior.
- Allow translated labels and changing content lengths without breaking the
  layout. Icon-only presentation must retain an accessible name.

## 7. Make State and Consequences Clear

An unobtrusive interface must not hide what the application is doing.

- Distinguish loading, empty, error, and successful states. Do not present a
  failure as an empty collection or a completed operation.
- Make background work and its progress discoverable without blocking
  unrelated browsing.
- Explain destructive actions and their scope before confirmation. Do not imply
  that an action is reversible unless the application supports recovery.
- Preserve user preferences. Temporary presentation, such as the viewer's dark
  theme, must not overwrite the saved application theme.

## Applying These Principles

When choosing between designs, prefer the option that makes the user's task
clearer while adding the least visual and interaction complexity. If a
principle conflicts with a concrete need, explain the tradeoff and record any
new shared rule in the component guidelines or token documentation.

These principles do not authorize a broad redesign. Apply them within the
requested scope, and validate changes using the component guidelines.
