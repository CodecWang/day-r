<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## React Naming

- Give variables initialized by React's `useRef` a `Ref` suffix, for both DOM
  refs (for example, `triggerRef`) and refs holding mutable values (for example,
  `previousPathRef`). Name values read from `.current` without the suffix.

## Design System

Before creating or modifying UI components, styles, layouts, or interactions:

- Read and follow [design principles](../../docs/design/design-principles.md).
- Read and follow [design token rules](../../docs/design/design-tokens.md).
- Read and follow [responsive design](../../docs/design/responsive-design.md).
- Read and follow [component guidelines](../../docs/design/component-guidelines.md).
- Follow official shadcn/ui documentation and the shadcn skill by default.
  The design documents record DayR-specific additions and exceptions, not a
  replacement for upstream guidance.
- Reuse existing UI components and theme tokens whenever possible.
- Do not introduce new visual patterns without a clear reason.
- Update the relevant design documentation when introducing or changing a
  DayR-specific visual rule. Do not duplicate upstream usage guidance.
  Respect documented exceptions and known implementation gaps.
- Validate affected themes, responsive layouts, accessibility states, and
  animations, including the project-specific checks in the component guidelines.

## Tailwind CSS

- Use the canonical utility names recommended by the project's Tailwind CSS
  version. For example, use `wrap-break-word` instead of `break-words`.
- When Tailwind reports a `suggestCanonicalClasses` diagnostic, use the
  suggested canonical class when it preserves the intended styling.
- Run `pnpm nx run web:lint` after changing Tailwind classes, including
  generated components. `oxlint-tailwindcss` checks utility syntax and scale
  tokens; Oxfmt handles sorting.
