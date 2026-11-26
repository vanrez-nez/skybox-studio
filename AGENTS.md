# Project Instructions

This project's UI is built with the `@tweakpad/ui` React bindings (`@tweakpad/ui/react`, widgets from `@tweakpad/ui/widgets/react`). The library's components, defaults and `--tp-*` design tokens are the source of truth. Tailwind theme keys in `src/styles.css` resolve to those tokens.

- Do not implement a custom look and feel for components unless the user explicitly asks for it. No magic numbers or heavy custom styling to imitate another design.
- Tailwind is being removed: don't add Tailwind classes in new or changed code. Prefer library layout (slots, Stack, Field, Input group…); when a layout-only rule is unavoidable (e.g. how two controls share a row), use a plain inline `style`.
- Read the component docs (`node_modules/@tweakpad/ui/docs/`) and use the control the docs recommend for each placement. Inside sidebar panels use the `inline` variants (Slider, Input, Select, Switch, Checkbox, Color input) for labelled rows; a compact control with no visible label (e.g. in a widget's header bar) uses the default variant, since `inline` reserves a label area. Prefer library compositions (Accordion, Tabs, Field, Menu, Dialog…) over hand-made containers.
- Tabs inside sidebar panels use `fullWidth`, so the strip lines up with the rows below it.
- Gradients use the library Gradient picker (`linear` for stop tracks, `variant="field"` for the nebula field), image viewing uses Image editor, and lockable value pairs use Field group `constraints`.
- Shared field rows live in `src/components/sidebar/fields.tsx` (they also map control events onto the undo-history contract); collapsible panels and groups use `src/components/sidebar/section-stack.tsx`. Help buttons are hints: `src/components/help/help-hint.tsx`.
- The app uses the library's default (non-flat) appearance: no `appearance` attribute on `<html>` in `index.html`. Don't strip or re-add edges by hand.
- Icons are lucide-react, placed in a Button's `icon-start` / `icon-end` slot.
- If a control cannot be expressed with the library, stop and report it so it can be added to the library instead of hand-rolling it.

Custom surfaces with no library equivalent (keep them small; their surrounding controls use the library):
- The 3D scene and its rotation gizmo (`src/components/scene/`).
- The branded launcher splash (`src/components/app/SplashScreen.tsx` + the `.splash*` rules in `src/styles.css`), which continues the pre-JS splash in `index.html`; its controls are library components.

Known library gaps (report upstream rather than hand-rolling around them):
- Number Input has no drag-to-scrub.
- Number Input `min`/`max` take part in native step validation, so bounds off the step grid (e.g. ±89.9) read as invalid; `NumberField` therefore clamps itself, and the field announces a 0–0 range to assistive technology.
- No slot for an action (e.g. a HelpHint) beside a Field/Select label — use an inline-style row.
- Menu item has no trailing slot for details other than a shortcut.
- Input has no commit event; undo brackets an edit with focus/blur.
- The library Dialog keeps its content mounted (and re-rendering) while closed, unlike the old shadcn dialog. Mount anything that does work on document changes (e.g. `BakePreview`, which re-bakes the sky) only while the dialog is open: `{open ? <Content /> : null}`.
- A Color input that is detached and reattached (Tabs detaches inactive panels) loses the style that joins its value text into the row, so the hex renders as a clipped boxed field. `TabPanel` marks every panel `keep-mounted` until the library fixes it.
- Field group constraints only follow typed input: a number Input's stepper or Arrow keys change the value without an `input` event, so a locked pair would drift. `ImageWidget` (scale) and `BakePreview` (2:1 size) therefore also apply the lock from the edited field's change handler — keep that until the library fixes it.

- An open Accordion item never shrinks: it sizes itself from its body's `scrollHeight`, and the body stretches to the panel's fixed height, so content that gets shorter (e.g. removing layers) leaves empty space below it. `src/styles.css` sets `align-self: start` on `::part(accordion-content-body)` until the library fixes it.

Never modify `src/runtime` (a separate package) as part of UI work.
