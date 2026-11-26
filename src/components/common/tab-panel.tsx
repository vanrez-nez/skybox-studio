import type { HTMLAttributes, ReactNode } from "react";

type TabPanelProps = {
  children: ReactNode;
  /** Matches the `value` of the Tabs' `<button slot="tab">`. */
  value: string;
};

/**
 * One panel of a library Tabs: an element in the `panel` slot carrying a `value` attribute, which
 * React's typings do not declare for non-form elements. Lay its content out with a Stack inside.
 */
export function TabPanel({ children, value }: TabPanelProps) {
  const attributes = { slot: "panel", value } as HTMLAttributes<HTMLElement>;

  return <section {...attributes}>{children}</section>;
}
