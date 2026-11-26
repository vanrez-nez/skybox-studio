export type TerrainParams = {
  creaseRounding: number;
  erosionDetail: number;
  erosionOctaves: number;
  erosionScale: number;
  erosionStrength: number;
  extent: number;
  frequency: number;
  gain: number;
  gullyWeight: number;
  octaves: number;
  reliefHeight: number;
  ridgeRounding: number;
  roughness: number;
  /**
   * Height of the sea around the island, 0..1 from the sea floor (ISLAND_FLOOR_HEIGHT) to the
   * highest generated terrain (SEA_LEVEL_TOP). Only moves the water: it does not resample terrain.
   */
  seaLevel: number;
  seed: number;
};

/** Normalized height that `seaLevel = 1` reaches: just above the highest generated terrain. */
export const SEA_LEVEL_TOP = 0.54;

export function createDefaultTerrainParams(): TerrainParams {
  return {
    creaseRounding: 0.07,
    erosionDetail: 1.45,
    erosionOctaves: 4,
    erosionScale: 0.2,
    erosionStrength: 0.1,
    // The rim must sit well beyond the scene's fog far distance, otherwise the terrain's outer edge
    // is visible as a hard line against the sky instead of fading out.
    extent: 2350,
    frequency: 0.8,
    gain: 0.51,
    gullyWeight: 0.18,
    octaves: 6,
    // Close to the source heightfield's 1:1 horizontal-to-vertical scale, which is what keeps its
    // analytic slopes, material classification and rendered relief describing the same surface.
    reliefHeight: 2275,
    ridgeRounding: 0.84,
    // Natural ground is rough; lower values make rock and grass read as wet or plastic.
    roughness: 1,
    // Floods only the deepest valleys, so the island stays mostly land; raise it for inlets and
    // lakes.
    seaLevel: 0.06,
    seed: 1337,
  };
}

const TERRAIN_PARAM_KEYS = [
  "creaseRounding",
  "erosionDetail",
  "erosionOctaves",
  "erosionScale",
  "erosionStrength",
  "extent",
  "frequency",
  "gain",
  "gullyWeight",
  "octaves",
  "reliefHeight",
  "ridgeRounding",
  "roughness",
  "seaLevel",
  "seed",
] as const;

// Scenario state is persisted independently of releases. Pick only current finite numeric fields so
// old Low/High colour values and the old flattened `height` field disappear naturally. Renaming the
// latter is intentional: persisted 400-unit previews must migrate to the mountain-scale default.
export function resolveTerrainParams(value: unknown): TerrainParams {
  const defaults = createDefaultTerrainParams();

  if (!value || typeof value !== "object") {
    return defaults;
  }

  const stored = value as Record<string, unknown>;
  const resolved = { ...defaults };

  for (const key of TERRAIN_PARAM_KEYS) {
    const candidate = stored[key];

    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      resolved[key] = candidate;
    }
  }

  return resolved;
}
