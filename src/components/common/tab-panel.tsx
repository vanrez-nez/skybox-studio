import type { HTMLAttributes, ReactNode } from "react";

type TabPanelProps = {
  children: ReactNode;
  /** Matches the `value` of the Tabs' `<button slot="tab">`. */
  value: string;
};

/**
 * One panel of a library Tabs: an element in the `panel` slot carrying a `value` attribute, which
 * React's typings do not declare for non-form elements. Lay its content out with a Stack inside.
 *
 * Panels are `keep-mounted`: Tabs otherwise detaches inactive panels and restores them on
 * activation, and a Color input that is detached and reattached loses the style that joins its
 * value text into the row (it renders as a clipped boxed field). Kept-mounted panels stay hidden
 * and inert instead. Drop this once the library keeps that style across reconnection.
 */
export function TabPanel({ children, value }: TabPanelProps) {
  const attributes = {
    "keep-mounted": "",
    slot: "panel",
    value,
  } as HTMLAttributes<HTMLElement>;

  return <section {...attributes}>{children}</section>;
}
