import { useMemo, useState } from "react";
import { CircleQuestionMark } from "lucide-react";
import { Button, Dialog, Tooltip } from "@tweakpad/ui/react";

import { MarkdownDocument } from "./markdown-document";

type HelpHintTrigger = "hover" | "click" | "both";

type HelpHintProps = {
  /** Raw markdown doc (frontmatter `title` + `description`, then the full body). Import via `?raw`. */
  doc: string;
  /** Accessible name of the help button. */
  label?: string;
  /** Hover shows the description as a hint; click opens the full document. Default "both". */
  trigger?: HelpHintTrigger;
};

type ParsedHelpDoc = { body: string; description: string; title: string };

// Minimal frontmatter parser for our controlled help docs: a leading `---` block of `key: value`
// lines (we read `title` + `description`); everything after is the markdown body.
function parseHelpDoc(raw: string): ParsedHelpDoc {
  const match = /^---\s*\n([\s\S]*?)\n---\s*\n?/.exec(raw);

  if (!match) {
    return { body: raw.trim(), description: "", title: "" };
  }

  let title = "";
  let description = "";

  for (const line of match[1].split("\n")) {
    const field = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line.trim());

    if (!field) {
      continue;
    }

    const value = field[2].trim().replace(/^["']|["']$/g, "");

    if (field[1] === "title") {
      title = value;
    } else if (field[1] === "description") {
      description = value;
    }
  }

  return { body: raw.slice(match[0].length).trim(), description, title };
}

/**
 * Help button: a ghost icon Button whose Tooltip hints the doc's description, and (for click) a
 * Dialog with the full document.
 */
export function HelpHint({ doc, label = "More info", trigger = "both" }: HelpHintProps) {
  const { body, description, title } = useMemo(() => parseHelpDoc(doc), [doc]);
  const [open, setOpen] = useState(false);
  const hoverable = trigger !== "click";
  const clickable = trigger !== "hover";

  const button = (
    <Button
      onClick={clickable ? () => setOpen(true) : undefined}
      size="icon-xs"
      slot={hoverable ? "trigger" : undefined}
      variant="ghost"
    >
      <CircleQuestionMark aria-hidden slot="icon-start" />
      {label}
    </Button>
  );

  return (
    <>
      {hoverable ? (
        <Tooltip delay={0}>
          {button}
          {description}
        </Tooltip>
      ) : (
        button
      )}
      {clickable ? (
        <Dialog
          description={description}
          label={title}
          onOpenChange={(event) => setOpen(event.detail.value)}
          open={open}
        >
          <MarkdownDocument source={body} />
        </Dialog>
      ) : null}
    </>
  );
}
