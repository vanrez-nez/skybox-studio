import type { CSSProperties } from "react";
import { Button, Stack } from "@tweakpad/ui/react";

import { GithubMark } from "@/components/app/GithubMark";
import { APP_NAME, REPO_LABEL, REPO_URL } from "@/lib/constants";

// The app shell's status bar: there is no library status-bar component, so the bar itself is
// plain layout on the library's tokens.
const FOOTER_STYLE: CSSProperties = {
  alignItems: "center",
  background: "var(--tp-background)",
  borderBlockStart: "1px solid var(--tp-border)",
  color: "var(--tp-muted-foreground)",
  display: "flex",
  flex: "none",
  fontSize: "var(--tp-text-xs)",
  justifyContent: "space-between",
  paddingInline: "var(--tp-space-2)",
};

const PRIMARY_TEXT_STYLE: CSSProperties = { color: "var(--tp-foreground)" };

// Persistent bottom status bar: project name + app/runtime versions on the left, GitHub link on the right.
export function AppFooter() {
  return (
    <footer aria-label="Status bar" style={FOOTER_STYLE}>
      <Stack align="center" direction="row" gap={1.5}>
        <span style={PRIMARY_TEXT_STYLE}>{APP_NAME}</span>
        <span>v{__APP_VERSION__}</span>
        <span aria-hidden>·</span>
        <span>runtime v{__RUNTIME_VERSION__}</span>
        <span aria-hidden>·</span>
        <span title="Build commit">{__COMMIT_HASH__}</span>
      </Stack>
      <Button
        href={REPO_URL}
        rel="noreferrer"
        size="xs"
        target="_blank"
        variant="ghost"
      >
        <GithubMark slot="icon-start" />
        {REPO_LABEL}
      </Button>
    </footer>
  );
}
