import { strToU8, zipSync } from "fflate";

import type { CatalogPresetMeta } from "@/catalog/catalog";
import { downloadBlob } from "@/lib/project-export";
import {
  activeDocumentSnapshot,
  activeTitle,
  toFileBaseName,
} from "@/store/document-actions";

/**
 * Development tool: packs the current document as a catalog preset — its document and a
 * preset.json named after it — into `<name>.zip`, to unpack as a new folder in src/catalog/presets.
 * Previews are not part of it: `npm run catalog:previews` renders every preset's with the same
 * framing.
 */
export function exportCatalogPreset(): void {
  const title = activeTitle();
  const meta: CatalogPresetMeta = { description: "", title };
  const json = (value: unknown) => strToU8(`${JSON.stringify(value, null, 2)}\n`);
  const zip = zipSync({
    "document.skybox.json": json(activeDocumentSnapshot()),
    "preset.json": json(meta),
  });

  downloadBlob(new Blob([zip], { type: "application/zip" }), `${toFileBaseName(title)}.zip`);
}
