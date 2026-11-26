import { describe, expect, it } from "vitest";

import { listCatalogPresets, loadCatalogDocument } from "@/catalog/catalog";

// Guards hand-authored catalog folders: every preset needs a title, a preview and a document the app
// can open.
const folders = Object.keys(import.meta.glob("./presets/*/*")).reduce((found, path) => {
  const [, , folder, file] = path.split("/");

  found.set(folder!, [...(found.get(folder!) ?? []), file!]);

  return found;
}, new Map<string, string[]>());

describe("preset catalog", () => {
  it("has a complete folder for every preset", () => {
    for (const [folder, files] of folders) {
      expect(files.sort(), folder).toEqual(
        expect.arrayContaining(["document.skybox.json", "preset.json", "preview.webp"])
      );
    }

    expect(listCatalogPresets().map((preset) => preset.id).sort()).toEqual([...folders.keys()].sort());
  });

  it("lists every preset with a title and a preview", () => {
    for (const preset of listCatalogPresets()) {
      expect(preset.title.trim(), preset.id).not.toBe("");
      expect(preset.previewUrl, preset.id).toBeTruthy();
    }
  });

  it("loads every preset's document", async () => {
    for (const preset of listCatalogPresets()) {
      const document = await loadCatalogDocument(preset.id);

      expect(document.layers.length, preset.id).toBeGreaterThan(0);
    }
  });

  it("rejects an id that is not in the catalog", async () => {
    await expect(loadCatalogDocument("missing")).rejects.toThrow("not in the catalog");
  });
});
