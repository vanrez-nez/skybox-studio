import type { ReactNode } from "react";

import { Section } from "@/components/sidebar/section-stack";

type WidgetProps = {
  children: ReactNode;
  title: ReactNode;
  /** Stable identity of the panel inside the sidebar's SectionStack (see SIDEBAR_SECTIONS). */
  value: string;
};

// One sidebar panel: a section of the sidebar SectionStack.
export function Widget(props: WidgetProps) {
  return <Section {...props} />;
}
