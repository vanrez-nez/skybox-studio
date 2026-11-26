import type { CSSProperties } from "react";

import { ViewTabs } from "@/components/app/layout/ViewTabs";
import { ThreeWorkspaceScene } from "./ThreeWorkspaceScene";
import { useWorkspaceStore } from "@/store/app";
import { workspaceViews } from "@/store/modules/scene";

// The viewport is one workspace pane: its own bordered, rounded surface with a header (title, and
// the Editor / Preview switch as its toolbar) above the scene. The other panes are the sidebar's
// panels; together they sit an even space-2 apart (see AppLayout / WorkspaceSplitLayout).
const PANE_STYLE: CSSProperties = {
  background: "var(--tp-card)",
  blockSize: "100%",
  border: "var(--tp-border-width) solid var(--tp-border)",
  borderRadius: "var(--tp-radius-lg)",
  display: "flex",
  flexDirection: "column",
  inlineSize: "100%",
  minBlockSize: 0,
  minInlineSize: 0,
  overflow: "hidden",
};
// Sized like the sidebar panels' headers (the separated accordion's: space-4 title inset, same
// height), so the viewport's title lines up with theirs across the gutter.
const HEADER_STYLE: CSSProperties = {
  alignItems: "center",
  borderBlockEnd: "var(--tp-border-width) solid var(--tp-border)",
  display: "flex",
  flex: "none",
  gap: "var(--tp-space-2)",
  justifyContent: "space-between",
  padding: "var(--tp-space-1-5) var(--tp-space-1-5) var(--tp-space-1-5) var(--tp-space-4)",
};
const TITLE_STYLE: CSSProperties = {
  flex: "1 1 auto",
  fontSize: "var(--tp-text-sm)",
  minInlineSize: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};
const BODY_STYLE: CSSProperties = {
  flex: "1 1 0",
  minBlockSize: 0,
  minInlineSize: 0,
  overflow: "hidden",
  position: "relative",
};

export function WorkspaceViewport() {
  const activeView = useWorkspaceStore((state) => state.activeView);
  const activeViewLabel =
    workspaceViews.find((workspaceView) => workspaceView.id === activeView)?.label ?? activeView;

  return (
    <section aria-label={`${activeViewLabel} mode`} style={PANE_STYLE}>
      <div style={HEADER_STYLE}>
        <div style={TITLE_STYLE}>Viewport</div>
        <ViewTabs />
      </div>
      <div style={BODY_STYLE}>
        <ThreeWorkspaceScene mode={activeView} />
      </div>
    </section>
  );
}
