// The demo's built-in scene.
//
// The bundled `sample-project` manifest is only a field-gradient plus a gradient — cheap enough that
// dynamic and static modes would cost the same and demonstrate nothing. This scene deliberately
// includes the expensive layers: a raymarched cloud layer in DYNAMIC motion (so the sky genuinely
// has per-frame work), a moon (compute-baked sprite, and a bright off-center feature to check the
// static bake lands in the right place), and a starfield (whose stars are a per-frame screen-space
// pass in dynamic mode and must be baked into the texture in static mode).
//
// Built in code from the runtime's exported default factories rather than hand-written JSON, so it
// can never drift out of sync with the param normalizers.
import {
  cloneSkyboxCloudsParams,
  createDefaultSkyboxMoonParams,
  FULL_MOON_SKYBOX_CLOUDS_PARAMS,
  SKYBOX_COVERAGE_PRESETS,
  type SkyboxManifestV2,
} from "skybox-studio-runtime";
import { DEFAULT_STARFIELD_PARAMS } from "skybox-studio-runtime/starfield";

const UPPER_HALF = SKYBOX_COVERAGE_PRESETS.find((preset) => preset.id === "upper-half")!.coverage;

export function createNightSkyManifest(): SkyboxManifestV2 {
  // The moonlit preset, not the default daytime deck — this is meant to read as a night sky.
  const clouds = cloneSkyboxCloudsParams(FULL_MOON_SKYBOX_CLOUDS_PARAMS);

  // The whole point of the dynamic/static comparison: without this the sky is already static and
  // both modes cost the same.
  clouds.motionMode = "dynamic";

  // Up and to the left of the default view. Equirect u = 0.5 is -Z and the demo camera looks toward
  // -Z, so this puts the moon on screen but off-center — a sharp, bright landmark for checking that
  // the baked sky lines up with the live one.
  const moon = createDefaultSkyboxMoonParams([-0.35, 0.35, -0.87]);

  // Near-full, so the sprite reads bright against the moonlit cloud deck above.
  moon.phase = 0.5;
  // The default sprite is ~28 degrees across, which dominates the frame. Scale it to something
  // moon-like while still being big enough to measure a centroid against.
  moon.placement.angularWidth = (9 * Math.PI) / 180;
  moon.placement.angularHeight = (9 * Math.PI) / 180;

  return {
    composition: { mode: "alpha-over", order: "bottom-to-top" },
    geometry: { type: "sphere" },
    // Layer-stack order: FIRST entry is the TOP layer. `getRenderableNodes` reverses the array so
    // the top of the list composites last — same convention as the editor's layer panel. Listing
    // the opaque gradient first would paint it over everything else.
    nodes: [
      {
        blendMode: "normal",
        enabled: true,
        id: "clouds",
        name: "Clouds",
        opacity: 100,
        params: clouds,
        type: "clouds",
      },
      {
        blendMode: "normal",
        enabled: true,
        id: "moon",
        name: "Moon",
        opacity: 100,
        params: moon,
        type: "moon",
      },
      {
        blendMode: "screen",
        enabled: true,
        id: "aurora",
        name: "Aurora",
        opacity: 70,
        params: {
          amplitude: 0.18,
          anchors: [
            { color: "#3aa0ff", x: 0.3, y: 0.6 },
            { color: "#a36bff", x: 0.7, y: 0.45 },
            { color: "#2bd1c4", x: 0.5, y: 0.82 },
          ],
          frequency: 1.2,
          mode: "inverse-distance",
          power: 2.2,
        },
        type: "field-gradient",
      },
      {
        blendMode: "screen",
        enabled: true,
        id: "stars",
        name: "Stars",
        opacity: 100,
        params: { ...DEFAULT_STARFIELD_PARAMS },
        type: "starfield",
      },
      {
        blendMode: "normal",
        enabled: true,
        id: "sky",
        name: "Sky",
        opacity: 100,
        params: {
          mode: "linear",
          rotation: 0,
          stops: [
            { color: "#05070f", location: 0, midpoint: 50, opacity: 100 },
            { color: "#101a33", location: 55, midpoint: 50, opacity: 100 },
            { color: "#2c4a73", location: 100, midpoint: 50, opacity: 100 },
          ],
        },
        type: "gradient",
      },
    ],
    // Authored coverage: this sky is designed to be seen from the ground up, so a static bake need
    // not spend texels below the horizon. The pane can override it.
    staticBake: { coverage: UPPER_HALF },
    version: 2,
  };
}
