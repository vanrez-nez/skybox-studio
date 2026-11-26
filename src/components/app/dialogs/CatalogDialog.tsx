import { type CSSProperties, Fragment, useEffect, useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  EmptyState,
  Image,
  List,
  ListItem,
  ListSeparator,
  ScrollArea,
  Stack,
} from "@tweakpad/ui/react";

import { listCatalogPresets, loadCatalogDocument, type CatalogPreset } from "@/catalog/catalog";
import { CATALOG_PREVIEW_SIZE } from "@/catalog/preview-capture";
import { importDocumentFromFile } from "@/store/document-actions";

type CatalogDialogProps = {
  onOpenChange: (open: boolean) => void;
  open: boolean;
};

// Bundled presets as a List of wide strips: each row's header is the preset's 21:8 Preview still,
// with its title and description below and Open as the row's action. Opening adds the preset to the
// saved documents as a new document; the catalog itself never changes. The list grows with the
// presets up to this height, then scrolls.
const SCROLL_STYLE: CSSProperties = { maxBlockSize: "min(36rem, 65vh)" };
const PREVIEW_RATIO = CATALOG_PREVIEW_SIZE.width / CATALOG_PREVIEW_SIZE.height;
const PREVIEW_STYLE: CSSProperties = {
  borderRadius: "var(--tp-radius-sm)",
  inlineSize: "100%",
};
// Fixed for the session: the catalog is bundled at build time.
const PRESETS = listCatalogPresets();

export function CatalogDialog({ onOpenChange, open }: CatalogDialogProps) {
  // The preset whose document is loading; every Open waits on it.
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setOpeningId(null);
      setError("");
    }
  }, [open]);

  async function openPreset(preset: CatalogPreset) {
    setOpeningId(preset.id);
    setError("");

    try {
      importDocumentFromFile(await loadCatalogDocument(preset.id), preset.title);
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setOpeningId(null);
    }
  }

  return (
    <Dialog
      description="Start a new document from a preset."
      label="Open from Catalog"
      onOpenChange={(event) => onOpenChange(event.detail.value)}
      open={open}
    >
      {/* The Dialog keeps its content mounted while closed; the previews only load while open. */}
      {open ? (
        <Stack gap="3">
          {error ? (
            <Alert announcement="polite" severity="danger" title="Couldn't open the preset">
              {error}
            </Alert>
          ) : null}

          {PRESETS.length === 0 ? (
            <EmptyState
              description="Presets added to the catalog will appear here."
              title="No presets yet"
            />
          ) : (
            <ScrollArea scrollEdgeFade style={SCROLL_STYLE}>
              <List aria-label="Catalog presets">
                {PRESETS.map((preset, index) => (
                  <Fragment key={preset.id}>
                    {index > 0 ? <ListSeparator /> : null}
                    <ListItem description={preset.description || undefined}>
                      <Image
                        alt=""
                        fit="cover"
                        ratio={PREVIEW_RATIO}
                        slot="header"
                        src={preset.previewUrl}
                        style={PREVIEW_STYLE}
                      />
                      {preset.title}
                      <Button
                        aria-label={`Open ${preset.title}`}
                        disabled={openingId !== null}
                        size="sm"
                        slot="actions"
                        variant="outline"
                        onClick={() => void openPreset(preset)}
                      >
                        {openingId === preset.id ? "Opening…" : "Open"}
                      </Button>
                    </ListItem>
                  </Fragment>
                ))}
              </List>
            </ScrollArea>
          )}
        </Stack>
      ) : null}

      <Button slot="footer" variant="ghost" onClick={() => onOpenChange(false)}>
        Cancel
      </Button>
    </Dialog>
  );
}
