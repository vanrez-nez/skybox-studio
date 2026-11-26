import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import type { FileEntry, FileSource } from "@tweakpad/ui/file-explorer";
import type { TpFileExplorer } from "@tweakpad/ui/widgets";
import { AlertDialog, Button, Dialog } from "@tweakpad/ui/react";
import { FileExplorer } from "@tweakpad/ui/widgets/react";

import { removeDocument, renameDocument } from "@/store/document-actions";
import {
  type DocumentEntry,
  useDocumentLibraryStore,
} from "@/store/document-library";

type OpenDocumentDialogProps = {
  onOpen: (id: string) => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
};

// The library's File explorer as a simple file picker (its documented picker composition): one flat
// folder of saved documents in the details view — name and last modified, newest first — without the
// folder tree, search or status bar. Renaming (F2 or the Rename button) and deleting (Delete or the
// Delete button) are the explorer's own operations, backed by the document library.
const EXPLORER_STYLE: CSSProperties = { blockSize: "min(24rem, 60vh)" };
const VIEWS = ["details"] as const;
const VISIBLE_COLUMNS = ["modified"];
const OPERATIONS = ["rename", "delete"] as const;
const NEWEST_FIRST = { column: "modified", direction: "descending" } as const;
const MESSAGES = {
  // The path bar names the one folder the picker shows.
  root: "Saved documents",
  emptyFolder: "No saved documents yet.",
  emptyFolderDescription: "Documents save as you edit.",
};

function toFileEntry(document: DocumentEntry): FileEntry {
  return {
    id: document.id,
    kind: "file",
    modified: document.updatedAt,
    name: document.title,
    parentId: null,
  };
}

// The document library as a file source: every document sits in the root folder. It reads the store
// on each call, so a refresh always lists the current library.
const documentSource: FileSource = {
  list: () => ({
    entries: Object.values(useDocumentLibraryStore.getState().documents).map(toFileEntry),
  }),
  rename: ({ id, name }) => {
    renameDocument(id, name);

    const document = useDocumentLibraryStore.getState().documents[id];

    if (!document) {
      throw new Error("That document no longer exists.");
    }

    return toFileEntry(document);
  },
  remove: ({ ids }) => {
    ids.forEach((id) => removeDocument(id));
  },
};

export function OpenDocumentDialog({ onOpen, onOpenChange, open }: OpenDocumentDialogProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // A delete waiting for confirmation; the explorer's own proposal is held back until then.
  const [pendingDelete, setPendingDelete] = useState<readonly FileEntry[] | null>(null);
  const explorerRef = useRef<TpFileExplorer | null>(null);

  useEffect(() => {
    if (open) {
      const { activeId, documents } = useDocumentLibraryStore.getState();

      setSelectedId(activeId && documents[activeId] ? activeId : null);
    } else {
      setPendingDelete(null);
    }
  }, [open]);

  function openDocument(id: string) {
    onOpen(id);
    onOpenChange(false);
  }

  return (
    <>
      <Dialog
        description="Pick a saved document to open."
        label="Open Document"
        onOpenChange={(event) => onOpenChange(event.detail.value)}
        open={open}
      >
        {/* The Dialog keeps its content mounted while closed; the explorer only lists while open. */}
        {open ? (
          <FileExplorer
            ref={explorerRef}
            defaultSort={NEWEST_FIRST}
            value={selectedId ? [selectedId] : []}
            label="Saved documents"
            messages={MESSAGES}
            onTpDelete={(event) => {
              // Confirm first: cancel the proposal and delete from the alert instead.
              event.preventDefault();
              setPendingDelete(event.detail.entries);
            }}
            onTpOpen={(event) => openDocument(event.detail.entry.id)}
            onTpValueChange={(event) => setSelectedId(event.detail.value[0] ?? null)}
            operations={OPERATIONS}
            search={false}
            selectionMode="single"
            sidebar={false}
            source={documentSource}
            statusBar={false}
            style={EXPLORER_STYLE}
            views={VIEWS}
            visibleColumns={VISIBLE_COLUMNS}
          />
        ) : null}

        <Button
          disabled={!selectedId}
          slot="footer"
          variant="ghost"
          onClick={() => void explorerRef.current?.startRename()}
        >
          <Pencil aria-hidden slot="icon-start" />
          Rename
        </Button>
        <Button
          disabled={!selectedId}
          slot="footer"
          variant="ghost"
          onClick={() => void explorerRef.current?.deleteSelection()}
        >
          <Trash2 aria-hidden slot="icon-start" />
          Delete
        </Button>
        <Button slot="footer" variant="ghost" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button
          disabled={!selectedId}
          slot="footer"
          onClick={() => selectedId && openDocument(selectedId)}
        >
          Open
        </Button>
      </Dialog>

      <AlertDialog
        description={`“${pendingDelete?.[0]?.name ?? ""}” will be permanently removed. This can't be undone.`}
        label="Delete document"
        onOpenChange={(event) => {
          if (!event.detail.value) {
            setPendingDelete(null);
          }
        }}
        open={pendingDelete !== null}
      >
        <Button slot="cancel" variant="ghost">
          Cancel
        </Button>
        <Button
          slot="confirm"
          variant="destructive"
          onClick={() => {
            pendingDelete?.forEach((entry) => removeDocument(entry.id));
            setPendingDelete(null);
            setSelectedId(null);
            explorerRef.current?.refresh();
          }}
        >
          Delete
        </Button>
      </AlertDialog>
    </>
  );
}
