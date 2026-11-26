# Project Instructions

This project's UI is built with the `@tweakpad/ui` React bindings (`@tweakpad/ui/react`, widgets from `@tweakpad/ui/widgets/react`). The library's components, defaults and `--tp-*` design tokens are the source of truth. Tailwind theme keys in `src/styles.css` resolve to those tokens.

- Do not implement a custom look and feel for components unless the user explicitly asks for it. No magic numbers or heavy custom styling to imitate another design.
- Tailwind is being removed: don't add Tailwind classes in new or changed code. Prefer library layout (slots, Stack, Field, Input group…); when a layout-only rule is unavoidable (e.g. how two controls share a row), use a plain inline `style`.
- Read the component docs (`node_modules/@tweakpad/ui/docs/`) and use the control the docs recommend for each placement. Inside sidebar panels use the `inline` variants (Slider, Input, Select, Switch, Checkbox, Color input); prefer library compositions (Accordion, Tabs, Field, Menu, Dialog…) over hand-made containers.
- Shared field rows live in `src/components/sidebar/fields.tsx` (they also map control events onto the undo-history contract); collapsible panels and groups use `src/components/sidebar/section-stack.tsx`. Help buttons are hints: `src/components/help/help-hint.tsx`.
- The app uses the library's default (non-flat) appearance: no `appearance` attribute on `<html>` in `index.html`. Don't strip or re-add edges by hand.
- Icons are lucide-react, placed in a Button's `icon-start` / `icon-end` slot.
- If a control cannot be expressed with the library, stop and report it so it can be added to the library instead of hand-rolling it.

Temporary exceptions (custom or still on shadcn until the library supports them):
- Lockable pair control: `src/components/ui/composables/point-input.tsx` (with `numeric-drag-input.tsx` and the shadcn `primitives/button` / `primitives/input` it imports). This is why `radix-ui`, `class-variance-authority` and `components.json` remain.
- Nebula field-gradient canvas/anchors, the linear gradient-stop track and the image pan/zoom viewport are custom surfaces; their surrounding controls use the library.

Never modify `src/runtime` (a separate package) as part of UI work.
