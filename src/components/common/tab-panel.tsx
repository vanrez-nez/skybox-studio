import type { HTMLAttributes, ReactNode } from "react";

type TabPanelProps = {
  children: ReactNode;
  className?: string;
  /** Matches the `value` of the Tabs' `<button slot="tab">`. */
  value: string;
};

/**
 * One panel of a library Tabs: an element in the `panel` slot carrying a `value` attribute, which
 * React's typings do not declare for non-form elements.
 */
export function TabPanel({ children, className, value }: TabPanelProps) {
  const attributes = { slot: "panel", value } as HTMLAttributes<HTMLElement>;

  return (
    <section className={className} {...attributes}>
      {children}
    </section>
  );
}
