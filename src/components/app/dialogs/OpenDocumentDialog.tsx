import { useEffect, useMemo, useRef, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import type { TpInput } from "@tweakpad/ui";
import {
  AlertDialog,
  Button,
  Dialog,
  EmptyState,
  Input,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Time,
  VisuallyHidden,
} from "@tweakpad/ui/react";

import {
  TITLE_MAX_LENGTH,
  removeDocument,
  renameDocument,
} from "@/store/document-actions";
import {
  listDocuments,
  useDocumentLibraryStore,
} from "@/store/document-library";

type OpenDocumentDialogProps = {
  onOpen: (id: string) => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
};

// Stable stand-in for the library while the dialog is closed.
const CLOSED_DOCUMENTS: ReturnType<
  typeof useDocumentLibraryStore.getState
>["documents"] = {};

export function OpenDocumentDialog({
  onOpen,
  onOpenChange,
  open,
}: OpenDocumentDialogProps) {
  // While closed the dialog ignores the library (autosave updates it on every edit), so it does
  // not re-render in the background; opening it reads the current documents.
  const documents = useDocumentLibraryStore((state) =>
    open ? state.documents : CLOSED_DOCUMENTS,
  );
  const activeId = useDocumentLibraryStore((state) => state.activeId);
  const entries = useMemo(() => listDocuments(documents), [documents]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const renameInputRef = useRef<TpInput | null>(null);
  // Same commit/cancel routing as the header rename: Enter and Escape both blur, this decides which.
  const exitRef = useRef<"commit" | "cancel">("commit");

  useEffect(() => {
    if (!open) {
      return;
    }

    setSelectedId(activeId ?? entries[0]?.id ?? null);
  }, [open, activeId, entries]);

  useEffect(() => {
    if (!open) {
      setEditingId(null);
      setPendingDeleteId(null);
    }
  }, [open]);

  useEffect(() => {
    if (!editingId) {
      return;
    }

    // The input renders its editor once it has updated; focus and select the draft then.
    const input = renameInputRef.current;

    void input?.updateComplete.then(() => {
      input.focus();
      input.select();
    });
  }, [editingId]);

  function startRename(id: string, title: string) {
    setDraft(title);
    exitRef.current = "commit";
    setEditingId(id);
  }

  function commitRename(id: string) {
    if (exitRef.current === "commit") {
      renameDocument(id, draft);
    }

    exitRef.current = "commit";
    setEditingId(null);
  }

  function handleOpen() {
    if (!selectedId) {
      return;
    }

    onOpen(selectedId);
    onOpenChange(false);
  }

  const pendingDeleteTitle = pendingDeleteId
    ? documents[pendingDeleteId]?.title
    : undefined;

  return (
    <>
      <Dialog
        description="Pick a saved document to open."
        label="Open Document"
        onOpenChange={(event) => onOpenChange(event.detail.value)}
        open={open}
      >
        {entries.length === 0 ? (
          <EmptyState title="No saved documents yet." />
        ) : (
          // Relative times refresh themselves; their tooltip shows the absolute date.
          <Table
            label="Saved documents"
            selectionPresentation="row"
            stickyHeader
          >
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>Last modified</TableHead>
                <TableHead>
                  <VisuallyHidden>Actions</VisuallyHidden>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => (
                <TableRow
                  key={entry.id}
                  onClick={() => setSelectedId(entry.id)}
                  onDoubleClick={() => {
                    if (editingId === entry.id) {
                      return;
                    }

                    setSelectedId(entry.id);
                    onOpen(entry.id);
                    onOpenChange(false);
                  }}
                  selected={selectedId === entry.id}
                >
                  <TableHead scope="row">
                    {editingId === entry.id ? (
                      <Input
                        ref={renameInputRef}
                        label="Document title"
                        maxLength={TITLE_MAX_LENGTH}
                        value={draft}
                        onBlur={() => commitRename(entry.id)}
                        onClick={(event) => event.stopPropagation()}
                        onDoubleClick={(event) => event.stopPropagation()}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            exitRef.current = "commit";
                            renameInputRef.current?.blur();
                          } else if (event.key === "Escape") {
                            event.preventDefault();
                            exitRef.current = "cancel";
                            renameInputRef.current?.blur();
                          }
                        }}
                        onValueChange={(event) =>
                          setDraft(String(event.detail.value ?? ""))
                        }
                      />
                    ) : (
                      entry.title
                    )}
                  </TableHead>
                  <TableCell>
                    <Time datetime={entry.updatedAt} mode="relative" />
                  </TableCell>
                  <TableCell>
                    <Stack align="center" direction="row" gap={0.5} justify="end">
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        onClick={(event) => {
                          event.stopPropagation();
                          startRename(entry.id, entry.title);
                        }}
                        onDoubleClick={(event) => event.stopPropagation()}
                      >
                        <Pencil aria-hidden slot="icon-start" />
                        Rename {entry.title}
                      </Button>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        onClick={(event) => {
                          event.stopPropagation();
                          setPendingDeleteId(entry.id);
                        }}
                        onDoubleClick={(event) => event.stopPropagation()}
                      >
                        <Trash2 aria-hidden slot="icon-start" />
                        Delete {entry.title}
                      </Button>
                    </Stack>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        <Button
          slot="footer"
          variant="ghost"
          onClick={() => onOpenChange(false)}
        >
          Cancel
        </Button>
        <Button slot="footer" disabled={!selectedId} onClick={handleOpen}>
          Open
        </Button>
      </Dialog>

      <AlertDialog
        description={`“${pendingDeleteTitle ?? ""}” will be permanently removed. This can't be undone.`}
        label="Delete document"
        onOpenChange={(event) => {
          if (!event.detail.value) {
            setPendingDeleteId(null);
          }
        }}
        open={pendingDeleteId !== null}
      >
        <Button slot="cancel" variant="ghost">
          Cancel
        </Button>
        <Button
          slot="confirm"
          variant="destructive"
          onClick={() => {
            if (pendingDeleteId) {
              removeDocument(pendingDeleteId);
            }

            setPendingDeleteId(null);
          }}
        >
          Delete
        </Button>
      </AlertDialog>
    </>
  );
}
