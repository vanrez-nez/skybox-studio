// Tweakpane controls for scenario 2.
//
// Kept separate from the scene so the pane talks to the demo only through the narrow callback set
// below. Readouts refresh from bake events, never per frame — a per-frame `refresh()` would burn
// frames and corrupt the very measurement this demo exists to make.
import { Pane } from "tweakpane";
import {
  SKYBOX_COVERAGE_CONTROLS,
  SKYBOX_COVERAGE_PRESETS,
  type SkyboxCoverageParams,
  type SkyboxStaticBakeQuality,
  type StaticBakeInfo,
} from "skybox-studio-runtime";

import { StatsPanePluginBundle, type StatsBladeApi } from "./tweak-pane/stats-blade";

export type PaneState = {
  coveragePreset: string;
  dpr: number;
  fov: number;
  geometry: "box" | "sphere";
  hdr: boolean;
  mode: "dynamic" | "static";
  quality: SkyboxStaticBakeQuality;
  source: "night-sky" | "moonlit-night" | "bundle";
};

export type PaneCallbacks = {
  onCoverageChange: (coverage: SkyboxCoverageParams | null) => void;
  onDprChange: (dpr: number) => void;
  onFovChange: (fov: number) => void;
  onGeometryChange: (geometry: "box" | "sphere") => void;
  onHdrChange: (hdr: boolean) => void;
  onModeChange: (mode: "dynamic" | "static") => void;
  onOpenFolder: () => void;
  onOpenZip: () => void;
  onQualityChange: (quality: SkyboxStaticBakeQuality) => void;
  onSourceChange: (source: PaneState["source"]) => void;
};

export type PaneHandle = {
  /** Re-read every readonly readout. Call on bake events — never per frame. */
  refreshReadouts: () => void;
  /**
   * Show `coverage` in the band controls, unless the user has already picked one. Lets the pane
   * display the band a manifest authored instead of guessing.
   */
  showEffectiveCoverage: (coverage: SkyboxCoverageParams) => void;
  /** Re-read every control from `state`, for changes made outside the pane. */
  sync: () => void;
  stats: StatsBladeApi;
};

const MIB = 1024 * 1024;

const CUSTOM_PRESET = "custom";

function formatMib(bytes: number) {
  return `${(bytes / MIB).toFixed(1)} MB`;
}

export function createScenarioPane({
  container,
  callbacks,
  getInfo,
  isAnimated,
  state,
}: {
  callbacks: PaneCallbacks;
  container: HTMLElement;
  getInfo: () => StaticBakeInfo | null;
  isAnimated: () => boolean;
  state: PaneState;
}): PaneHandle {
  const pane = new Pane({ container, title: "Skybox Runtime" });

  pane.registerPlugin(StatsPanePluginBundle);

  const stats = pane.addBlade({ view: "stats" }) as StatsBladeApi;

  stats.setRenderer("WebGPU");

  // Editable copy of the coverage band, shown when the preset dropdown says "Custom". Seeded from
  // whichever preset `state` starts on, so the sliders agree with the dropdown on first paint.
  const initialPreset =
    SKYBOX_COVERAGE_PRESETS.find((preset) => preset.id === state.coveragePreset) ??
    SKYBOX_COVERAGE_PRESETS[0];
  const custom: SkyboxCoverageParams = { ...initialPreset.coverage };

  // ----- Mode -------------------------------------------------------------------------------
  const modeFolder = pane.addFolder({ title: "Mode" });

  modeFolder
    .addBinding(state, "mode", {
      label: "render",
      options: { Dynamic: "dynamic", Static: "static" },
    })
    .on("change", (event) => {
      callbacks.onModeChange(event.value);
      applyModeVisibility();
      refreshReadouts();
    });

  const animatedReadout = modeFolder.addBinding(
    {
      get animated() {
        return isAnimated() ? "yes — needs a frame loop" : "no — render on demand";
      },
    },
    "animated",
    { readonly: true },
  );

  const fetchReadout = modeFolder.addBinding(
    {
      get fetches() {
        const info = getInfo();

        if (!info) {
          return "full composition";
        }

        return info.remainderHeight > 0 ? "2 / fragment" : "1 / fragment";
      },
    },
    "fetches",
    { label: "sky cost", readonly: true },
  );

  // ----- Static quality ---------------------------------------------------------------------
  const qualityFolder = pane.addFolder({ title: "Static quality" });

  qualityFolder
    .addBinding(state, "quality", {
      label: "tier",
      options: { Low: "low", Medium: "medium", High: "high" },
    })
    .on("change", (event) => {
      callbacks.onQualityChange(event.value);
    });

  qualityFolder.addBinding(state, "hdr", { label: "half-float" }).on("change", (event) => {
    callbacks.onHdrChange(event.value);
  });

  const budgetReadouts = [
    qualityFolder.addBinding(
      {
        get texture() {
          const info = getInfo();

          return info ? `${info.width} x ${info.height}` : "—";
        },
      },
      "texture",
      { readonly: true },
    ),
    qualityFolder.addBinding(
      {
        get ideal() {
          const info = getInfo();

          return info ? `${info.idealWidth} x ${info.idealHeight}` : "—";
        },
      },
      "ideal",
      { label: "screen wants", readonly: true },
    ),
    qualityFolder.addBinding(
      {
        get memory() {
          const info = getInfo();

          return info ? `${formatMib(info.bytes)} of ${formatMib(info.budgetBytes)}` : "—";
        },
      },
      "memory",
      { readonly: true },
    ),
    qualityFolder.addBinding(
      {
        get density() {
          const info = getInfo();

          return info ? `${info.texelsPerDegree.toFixed(1)} texels/deg` : "—";
        },
      },
      "density",
      { readonly: true },
    ),
    qualityFolder.addBinding(
      {
        get sharpness() {
          const info = getInfo();

          return info ? `${(info.qualityScale * 100).toFixed(0)}% of ideal` : "—";
        },
      },
      "sharpness",
      { readonly: true },
    ),
    qualityFolder.addBinding(
      {
        get limitedBy() {
          return getInfo()?.reason ?? "—";
        },
      },
      "limitedBy",
      { label: "limited by", readonly: true },
    ),
    qualityFolder.addBinding(
      {
        get hardware() {
          const info = getInfo();

          return info ? `max texture ${info.maxTextureSize}` : "—";
        },
      },
      "hardware",
      { readonly: true },
    ),
    qualityFolder.addBinding(
      {
        get bake() {
          const info = getInfo();

          return info ? `${info.bakeDurationMs.toFixed(0)} ms` : "—";
        },
      },
      "bake",
      { label: "bake time", readonly: true },
    ),
  ];

  // ----- Coverage ---------------------------------------------------------------------------
  const coverageFolder = pane.addFolder({ title: "Coverage" });
  const presetOptions: Record<string, string> = { Custom: CUSTOM_PRESET };

  SKYBOX_COVERAGE_PRESETS.forEach((preset) => {
    presetOptions[preset.label] = preset.id;
  });

  const presetBinding = coverageFolder.addBinding(state, "coveragePreset", {
    label: "band",
    options: presetOptions,
  });

  // Until the user picks a band, the manifest's authored coverage (if any) is what actually applies,
  // so the controls mirror it rather than asserting a value of their own.
  let coverageTouched = false;

  presetBinding.on("change", (event) => {
    const preset = SKYBOX_COVERAGE_PRESETS.find((entry) => entry.id === event.value);

    if (preset) {
      Object.assign(custom, preset.coverage);
      coverageBindings.forEach((binding) => binding.refresh());
    }

    coverageTouched = true;
    callbacks.onCoverageChange({ ...custom });
  });

  const coverageBindings = SKYBOX_COVERAGE_CONTROLS.map((control) =>
    coverageFolder
      .addBinding(custom, control.parameter, {
        label: control.label,
        max: control.max,
        min: control.min,
        step: control.step,
      })
      .on("change", () => {
        // Any manual edit means the band no longer matches a named preset.
        state.coveragePreset = CUSTOM_PRESET;
        coverageTouched = true;
        presetBinding.refresh();
        callbacks.onCoverageChange({ ...custom });
      }),
  );

  const coveredReadout = coverageFolder.addBinding(
    {
      get covered() {
        const info = getInfo();

        return info ? `${(info.coverageFraction * 100).toFixed(0)}% of sphere` : "—";
      },
    },
    "covered",
    { readonly: true },
  );

  // ----- View -------------------------------------------------------------------------------
  const viewFolder = pane.addFolder({ title: "View" });

  viewFolder
    .addBinding(state, "fov", { label: "FOV", max: 110, min: 20, step: 1 })
    .on("change", (event) => callbacks.onFovChange(event.value));

  // The heart of the demo: changing DPR changes the drawing buffer, so the budget solver re-solves
  // and the readouts above show the texture stepping up or down while memory stays under budget.
  viewFolder
    .addBinding(state, "dpr", { label: "device pixels", max: 3, min: 0.5, step: 0.25 })
    .on("change", (event) => callbacks.onDprChange(event.value));

  viewFolder
    .addBinding(state, "geometry", { options: { Sphere: "sphere", Box: "box" } })
    .on("change", (event) => callbacks.onGeometryChange(event.value));

  // ----- Content ----------------------------------------------------------------------------
  const contentFolder = pane.addFolder({ title: "Content" });

  contentFolder
    .addBinding(state, "source", {
      label: "scene",
      options: {
        "Moonlit night": "moonlit-night",
        "Night sky (rich)": "night-sky",
        "Sample bundle": "bundle",
      },
    })
    .on("change", (event) => callbacks.onSourceChange(event.value));

  contentFolder.addButton({ title: "Open bundle folder…" }).on("click", callbacks.onOpenFolder);
  contentFolder.addButton({ title: "Open .zip…" }).on("click", callbacks.onOpenZip);

  function applyModeVisibility() {
    const isStatic = state.mode === "static";

    qualityFolder.hidden = !isStatic;
    coverageFolder.hidden = !isStatic;
  }

  function refreshReadouts() {
    animatedReadout.refresh();
    fetchReadout.refresh();
    coveredReadout.refresh();
    budgetReadouts.forEach((binding) => binding.refresh());
  }

  applyModeVisibility();
  refreshReadouts();

  return {
    refreshReadouts,
    showEffectiveCoverage: (coverage) => {
      if (coverageTouched) {
        return;
      }

      Object.assign(custom, coverage);
      state.coveragePreset =
        SKYBOX_COVERAGE_PRESETS.find(
          (preset) =>
            preset.coverage.altitudeCenterDeg === coverage.altitudeCenterDeg &&
            preset.coverage.altitudeSpanDeg === coverage.altitudeSpanDeg &&
            preset.coverage.azimuthCenterDeg === coverage.azimuthCenterDeg &&
            preset.coverage.azimuthSpanDeg === coverage.azimuthSpanDeg,
        )?.id ?? CUSTOM_PRESET;
      presetBinding.refresh();
      coverageBindings.forEach((binding) => binding.refresh());
    },
    stats,
    sync: () => {
      pane.refresh();
      applyModeVisibility();
      refreshReadouts();
    },
  };
}
