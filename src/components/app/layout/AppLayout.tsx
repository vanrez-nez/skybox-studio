import { type CSSProperties, useEffect, useState } from "react";

import { AppMenu } from "@/components/app/menu/AppMenu";
import { SplashScreen } from "@/components/app/SplashScreen";
import { useDocumentLibrarySync } from "@/components/app/useDocumentLibrarySync";
import { splashHidden } from "@/lib/splash-prefs";
import { WorkspaceViewport } from "@/components/scene/WorkspaceViewport";
import { useWorkspaceStore } from "@/store/app";
import { openDocument } from "@/store/document-actions";
import {
  ImageExportDialog,
  RuntimeExportDialog,
} from "../dialogs/ExportDialog";
import { CatalogDialog } from "../dialogs/CatalogDialog";
import { OpenDocumentDialog } from "../dialogs/OpenDocumentDialog";
import { AppFooter } from "./AppFooter";
import { DocumentTitle } from "./DocumentTitle";
import { WorkspaceSplitLayout } from "./WorkspaceSplitLayout";

// The app shell: a full-height column of header, workspace and status bar, all on the page
// background with no rules between them — the workspace's panes carry the edges. The header is
// three columns (1fr / auto / 1fr) so the document title stays truly centred regardless of menu
// width; the trailing column is empty (view controls live in the viewport pane's own header).
const SHELL_STYLE: CSSProperties = {
  background: "var(--tp-background)",
  blockSize: "100vh",
  color: "var(--tp-foreground)",
  display: "flex",
  flexDirection: "column",
  inlineSize: "100%",
  overflow: "hidden",
};
// Optically centred on the band from the window's top to the panes' top edge, which includes the
// workspace's gap below it (space-2): the block padding sits on the side away from that gap.
const HEADER_STYLE: CSSProperties = {
  alignItems: "center",
  display: "grid",
  flex: "none",
  gap: "var(--tp-space-2)",
  gridTemplateColumns: "1fr auto 1fr",
  padding: "var(--tp-space-2) var(--tp-space-2) 0",
};
// Half of every gap pads the workspace and half pads each panel, so all gaps (edge to pane and pane
// to pane) come out even at space-2.
const MAIN_STYLE: CSSProperties = {
  display: "flex",
  flex: "1 1 0",
  minBlockSize: 0,
  padding: "var(--tp-space-1)",
};

export function AppLayout() {
  const lastMenuEvent = useWorkspaceStore((state) => state.lastMenuEvent);
  const [isImageExportOpen, setIsImageExportOpen] = useState(false);
  const [isRuntimeExportOpen, setIsRuntimeExportOpen] = useState(false);
  const [isOpenDocumentOpen, setIsOpenDocumentOpen] = useState(false);
  const [isCatalogOpen, setIsCatalogOpen] = useState(false);
  const [splashOpen, setSplashOpen] = useState(() => !splashHidden());

  useDocumentLibrarySync();

  useEffect(() => {
    if (lastMenuEvent?.id === "file.export.image") {
      setIsImageExportOpen(true);
    } else if (lastMenuEvent?.id === "file.export.runtime") {
      setIsRuntimeExportOpen(true);
    } else if (lastMenuEvent?.id === "file.open") {
      setIsOpenDocumentOpen(true);
    } else if (lastMenuEvent?.id === "file.open.catalog") {
      setIsCatalogOpen(true);
    }
  }, [lastMenuEvent?.id, lastMenuEvent?.issuedAt]);

  return (
    <>
      {/* While the splash is up the app behind it is inert, so keyboard focus stays in the splash. */}
      <div inert={splashOpen} style={SHELL_STYLE}>
        <header style={HEADER_STYLE}>
          <AppMenu />
          <DocumentTitle onShowAll={() => setIsOpenDocumentOpen(true)} />
        </header>
        <main style={MAIN_STYLE}>
          <WorkspaceSplitLayout>
            <WorkspaceViewport />
          </WorkspaceSplitLayout>
        </main>
        <AppFooter />
      </div>

      <OpenDocumentDialog
        open={isOpenDocumentOpen}
        onOpen={openDocument}
        onOpenChange={setIsOpenDocumentOpen}
      />
      <CatalogDialog open={isCatalogOpen} onOpenChange={setIsCatalogOpen} />
      <ImageExportDialog
        open={isImageExportOpen}
        onOpenChange={setIsImageExportOpen}
      />
      <RuntimeExportDialog
        open={isRuntimeExportOpen}
        onOpenChange={setIsRuntimeExportOpen}
      />
      {/* Last, so it stacks above every dialog — the app boots behind the blurred overlay. */}
      {splashOpen ? (
        <SplashScreen onDismiss={() => setSplashOpen(false)} />
      ) : null}
    </>
  );
}
