import type { ReactNode } from "react";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@tweakpad/ui/react";

import { WorkspaceSidebar } from "./WorkspaceSidebar";

type WorkspaceSplitLayoutProps = {
  children: ReactNode;
};

// String sizes are percentages of the group; each panel host scrolls its own overflow.
export function WorkspaceSplitLayout({ children }: WorkspaceSplitLayoutProps) {
  return (
    <ResizablePanelGroup
      className="h-full min-h-0 w-full min-w-0"
      orientation="horizontal"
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
