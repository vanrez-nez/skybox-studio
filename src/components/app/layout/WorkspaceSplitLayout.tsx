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

// String sizes are percentages of the group; each panel host scrolls its own overflow.
export function WorkspaceSplitLayout({ children }: WorkspaceSplitLayoutProps) {
  return (
    <ResizablePanelGroup
      orientation="horizontal"
      style={GROUP_STYLE}
    >
      <ResizablePanel defaultSize="80%" id="workspace-content" minSize="40%">
        {children}
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel
        defaultSize="20%"
        id="workspace-sidebar"
        maxSize="35%"
        minSize="15%"
      >
        <WorkspaceSidebar />
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
