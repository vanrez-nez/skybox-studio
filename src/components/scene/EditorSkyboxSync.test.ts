import { describe, expect, it, vi } from "vitest";

import {
  BAKED_PARAMS_SETTLE_FRAMES,
  EditorSkyboxSync,
} from "@/components/scene/EditorSkyboxSync";
import type { EffectLayer } from "@/effects/effect-layer";
import {
  createDefaultStarfieldState,
  type StarfieldState,
} from "@/effects/layers/starfield/state";

function starfieldLayer(params: StarfieldState): EffectLayer<StarfieldState> {
  return {
    blendMode: "screen",
    enabled: true,
    id: "stars",
    locked: false,
    name: "Starfield",
    opacity: 1,
    params,
    type: "starfield",
  };
}

function setup() {
  const frames: Array<() => void> = [];
  const skybox = {
    setManifest: vi.fn(),
    updateLayerComposition: vi.fn(),
    updateStarfieldLayer: vi.fn(),
  };
  const onRender = vi.fn();
  const sync = new EditorSkyboxSync({
    cancelFrame: () => {},
    onRender,
    onSkyGeometryChange: () => {},
    requestFrame: (callback) => frames.push(callback),
    skybox: skybox as never,
  });
  const base = createDefaultStarfieldState();
  let state = { effectLayers: [starfieldLayer(base)], previewBlendMode: null, skyGeometryType: "sphere" as never };

  sync.prime(state);

  const edit = (params: StarfieldState) => {
    state = { ...state, effectLayers: [starfieldLayer(params)] };
    sync.sync(state);
  };
  const runFrames = (count: number) => {
    for (let i = 0; i < count; i++) {
      frames.shift()?.();
    }
  };
  const lastForwarded = () =>
    skybox.updateStarfieldLayer.mock.lastCall?.[1] as { nebula: { uCoverage: number }; stars: { uBright: number } };

  return { base, edit, lastForwarded, runFrames, skybox };
}

describe("EditorSkyboxSync baked params", () => {
  it("forwards star params immediately", () => {
    const { base, edit, lastForwarded } = setup();

    edit({ ...base, stars: { ...base.stars, uBright: 5 } });

    expect(lastForwarded().stars.uBright).toBe(5);
  });

  it("holds a nebula change back until it has stayed put for the settle frames", () => {
    const { base, edit, lastForwarded, runFrames } = setup();
    const coverage = base.nebula.uCoverage;

    edit({ ...base, nebula: { ...base.nebula, uCoverage: coverage + 0.1 } });
    // The stars stay live meanwhile, on the nebula the skybox already shows.
    expect(lastForwarded().nebula.uCoverage).toBe(coverage);

    runFrames(BAKED_PARAMS_SETTLE_FRAMES - 1);
    expect(lastForwarded().nebula.uCoverage).toBe(coverage);

    runFrames(1);
    expect(lastForwarded().nebula.uCoverage).toBeCloseTo(coverage + 0.1);
  });

  it("restarts the wait on every change, so a continuous drag never bakes mid-move", () => {
    const { base, edit, lastForwarded, runFrames } = setup();
    const coverage = base.nebula.uCoverage;

    for (let step = 1; step <= 20; step++) {
      edit({ ...base, nebula: { ...base.nebula, uCoverage: coverage + step * 0.01 } });
      runFrames(1);
    }

    expect(lastForwarded().nebula.uCoverage).toBe(coverage);

    runFrames(BAKED_PARAMS_SETTLE_FRAMES);
    expect(lastForwarded().nebula.uCoverage).toBeCloseTo(coverage + 0.2);
  });
});
