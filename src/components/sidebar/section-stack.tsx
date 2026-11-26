import { useState, type CSSProperties, type ReactNode } from "react";
import { Accordion, AccordionItem, Separator, Stack } from "@tweakpad/ui/react";

type AccordionVariant = "plain" | "line" | "outline" | "separated";

type SectionStackProps = {
  children: ReactNode;
  /** Every item value that can appear in this stack; items open by default until a reader closes them. */
  values: readonly string[];
  variant?: AccordionVariant;
};

/**
 * A stack of independently collapsible sections (Accordion, several open at once). The Accordion
 * forgets the open state of items that are not rendered, so the stack owns which ones the reader
 * closed: an item that appears later (another layer's panel, another mode's groups) opens by
 * default, and a closed one stays closed when it comes back.
 */
export function SectionStack({
  children,
  values,
  variant = "plain",
}: SectionStackProps) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set());

  return (
    <Accordion
      onValueChange={(event) => {
        const next = new Set(event.detail.value);
        const previous = event.detail.previousValue;

        setClosed((current) => {
          const updated = new Set(current);

          for (const value of previous) {
            if (!next.has(value)) {
              updated.add(value);
            }
          }

          for (const value of next) {
            updated.delete(value);
          }

          return updated;
        });
      }}
      selectionMode="multiple"
      value={values.filter((value) => !closed.has(value))}
      variant={variant}
    >
      {children}
    </Accordion>
  );
}

type SectionProps = {
  children: ReactNode;
  title: ReactNode;
  /** Stable identity of the section inside its SectionStack. */
  value: string;
};

/** One collapsible section of a SectionStack: the title is the disclosure label. */
export function Section({ children, title, value }: SectionProps) {
  return (
    <AccordionItem value={value}>
      <span slot="label">{title}</span>
      <Stack gap={2}>{children}</Stack>
    </AccordionItem>
  );
}

// A section's rows sit a Stack gap (--tp-space-2) apart; the margin triples that space on each side
// of the rule, so a panel's layer-wide controls read as a group apart from its tabs. The rule is
// dimmed to half strength so the spacing does most of the dividing.
const SECTION_SEPARATOR_STYLE: CSSProperties = {
  marginBlock: "var(--tp-space-4)",
  opacity: 0.5,
};

/** Divides a panel's layer-wide controls from the tabs (or groups) below them. */
export function SectionSeparator() {
  return <Separator style={SECTION_SEPARATOR_STYLE} />;
}
