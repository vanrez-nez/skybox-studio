import { strToU8, zipSync } from "fflate";

import { CATALOG_PREVIEW_SIZE, type CatalogPresetMeta } from "@/catalog/catalog";
import { downloadBlob } from "@/lib/project-export";
import { captureViewport } from "@/lib/viewport-capture";
import {
  activeDocumentSnapshot,
  activeTitle,
  toFileBaseName,
} from "@/store/document-actions";

/**
 * Development tool: packs the current document as a catalog preset — its document, a preset.json
 * named after it and a 21:8 still of the viewport — into `<name>.zip`, to unpack as a new folder in
 * src/catalog/presets. Capture from Preview, framed as the preset should be seen.
 */
export async function exportCatalogPreset(): Promise<void> {
  const title = activeTitle();
  const preview = await captureViewport(CATALOG_PREVIEW_SIZE.width, CATALOG_PREVIEW_SIZE.height);
  const meta: CatalogPresetMeta = { description: "", title };
  const json = (value: unknown) => strToU8(`${JSON.stringify(value, null, 2)}\n`);
  const zip = zipSync({
    "document.skybox.json": json(activeDocumentSnapshot()),
    "preset.json": json(meta),
    "preview.webp": new Uint8Array(await preview.arrayBuffer()),
  });

  downloadBlob(new Blob([zip], { type: "application/zip" }), `${toFileBaseName(title)}.zip`);
}
