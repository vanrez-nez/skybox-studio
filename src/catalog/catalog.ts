import { isSkyboxDocument, type SkyboxDocument } from "@/effects/skybox-document";

// The preset catalog: starting points bundled with the app, opened as new documents (File ▸ Open ▸
// From Catalog). Each preset is a folder under ./presets holding three files:
//
//   preset.json           { "title": string, "description"?: string, "order"?: number }
//   document.skybox.json  the skybox document
//   preview.webp          a 21:8 still of the preset in Preview
//
// In development, File ▸ Export ▸ Catalog Preset writes all three for the current document as a zip
// to unpack into a new folder here. Presets should use procedural layers only: image layers keep
// their pixels in this browser's storage, not in the document.

export type CatalogPresetMeta = {
  title: string;
  description?: string;
  /** Lower first; presets without one follow, by title. */
  order?: number;
};

export type CatalogPreset = CatalogPresetMeta & {
  /** The preset's folder name. */
  id: string;
  /** URL of the 21:8 preview still, when the folder has one. */
  previewUrl?: string;
};

/** Size of a preview still: 21:8, wide enough for a high-density dialog row. */
export const CATALOG_PREVIEW_SIZE = { height: 512, width: 1344 } as const;

const metas = import.meta.glob<CatalogPresetMeta>("./presets/*/preset.json", {
  eager: true,
  import: "default",
});
const previews = import.meta.glob<string>("./presets/*/preview.webp", {
  eager: true,
  import: "default",
  query: "?url",
});
// Documents load on demand: only the one being opened is fetched.
const documents = import.meta.glob<unknown>("./presets/*/document.skybox.json", {
  import: "default",
});

const folderOf = (path: string) => path.split("/").slice(-2, -1)[0] ?? path;
const pathIn = (id: string, file: string) => `./presets/${id}/${file}`;

export function listCatalogPresets(): CatalogPreset[] {
  return Object.entries(metas)
    .map(([path, meta]) => {
      const id = folderOf(path);

      return { ...meta, id, previewUrl: previews[pathIn(id, "preview.webp")] };
    })
    .filter((preset) => documents[pathIn(preset.id, "document.skybox.json")])
    .sort(
      (a, b) =>
        (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY) ||
        a.title.localeCompare(b.title)
    );
}

export async function loadCatalogDocument(id: string): Promise<SkyboxDocument> {
  const load = documents[pathIn(id, "document.skybox.json")];

  if (!load) {
    throw new Error("That preset is not in the catalog.");
  }

  const document = await load();

  if (!isSkyboxDocument(document)) {
    throw new Error("That preset's document is not a valid Skybox Studio document.");
  }

  return document;
}
