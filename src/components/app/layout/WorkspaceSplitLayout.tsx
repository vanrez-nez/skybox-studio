import type { CSSProperties, ReactNode } from "react";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@tweakpad/ui/react";

import { WorkspaceSidebar } from "./WorkspaceSidebar";

type WorkspaceSplitLayoutProps = {
  children: ReactNode;
};

const GROUP_STYLE: CSSProperties = {
  blockSize: "100%",
  inlineSize: "100%",
  minBlockSize: 0,
  minInlineSize: 0,
};
// Each panel pads half of the gap between panes (the workspace pads the other half), so the resize
// handle sits centred in an even space-2 gutter. The sidebar scrolls, so it pads inside its own
// scroll area instead (WorkspaceSidebar), keeping the scrollbar in the gutter rather than over its
// panels. The handle's look is in styles.css ([data-workspace-layout]): grip only, no rule.
const PANEL_STYLE: CSSProperties = { overflow: "hidden", padding: "var(--tp-space-1)" };
// The panel host would otherwise scroll too (beneath the sidebar's own scroll area).
const SIDEBAR_PANEL_STYLE: CSSProperties = { overflow: "hidden" };

// String sizes are percentages of the group. Panel hosts clip: the viewport pane fits its panel and
// the sidebar scrolls inside its own scroll area.
export function WorkspaceSplitLayout({ children }: WorkspaceSplitLayoutProps) {
  return (
    <ResizablePanelGroup
      data-workspace-layout=""
      orientation="horizontal"
      style={GROUP_STYLE}
    >
      <ResizablePanel defaultSize="80%" id="workspace-content" minSize="40%" style={PANEL_STYLE}>
        {children}
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel
        defaultSize="20%"
        id="workspace-sidebar"
        maxSize="35%"
        minSize="15%"
        style={SIDEBAR_PANEL_STYLE}
      >
        <WorkspaceSidebar />
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
