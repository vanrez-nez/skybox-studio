import type { CSSProperties } from "react";

import { ViewTabs } from "@/components/app/layout/ViewTabs";
import { ThreeWorkspaceScene } from "./ThreeWorkspaceScene";
import { useWorkspaceStore } from "@/store/app";
import { workspaceViews } from "@/store/modules/scene";

const VIEWPORT_STYLE: CSSProperties = {
  blockSize: "100%",
  inlineSize: "100%",
  overflow: "hidden",
  position: "relative",
};

// The view switch floats over the scene, centered at the top.
const VIEW_SWITCH_STYLE: CSSProperties = {
  insetBlockStart: "var(--tp-space-3)",
  insetInlineStart: "50%",
  position: "absolute",
  transform: "translateX(-50%)",
  zIndex: 1,
};

export function WorkspaceViewport() {
  const activeView = useWorkspaceStore((state) => state.activeView);
  const activeViewLabel =
    workspaceViews.find((workspaceView) => workspaceView.id === activeView)?.label ?? activeView;

  return (
    <section aria-label={`${activeViewLabel} mode`} style={VIEWPORT_STYLE}>
      <ThreeWorkspaceScene mode={activeView} />
      <div style={VIEW_SWITCH_STYLE}>
        <ViewTabs />
      </div>
    </section>
  );
}
