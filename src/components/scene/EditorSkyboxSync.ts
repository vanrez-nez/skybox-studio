import {
  createSkyboxManifest,
  layerToManifestLayer,
} from "@/effects/skybox-manifest";
import { getEffectLayerAddon, type EffectLayer } from "@/effects/effect-layer";
import type { SkyGeometryType } from "@/store/modules/scene";
import type { EffectLayerBlendModePreview } from "@/store/modules/layers";
import { Skybox } from "@/runtime/index";

type EditorSkyboxSyncState = {
  effectLayers: EffectLayer[];
  previewBlendMode: EffectLayerBlendModePreview | null;
  skyGeometryType: SkyGeometryType;
};

type EditorSkyboxSyncOptions = {
  cancelFrame?: (handle: number) => void;
  onRender: () => void;
  onSkyGeometryChange: (skyGeometryType: SkyGeometryType) => void;
  requestFrame?: (callback: () => void) => number;
  skybox: Skybox;
};

/**
 * Rendered frames a baked param must hold still before it is forwarded. Counted in frames, not
 * time: a bake stalls the GPU, and a wall-clock wait would count that stall as stillness — every
 * slider tick after the first bake would then trigger another, locking the drag up.
 */
export const BAKED_PARAMS_SETTLE_FRAMES = 8;

function getEffectiveBlendMode(
  layer: EffectLayer,
  previewBlendMode: EffectLayerBlendModePreview | null
) {
  return previewBlendMode?.layerId === layer.id ? previewBlendMode.blendMode : layer.blendMode;
}

function getLayerTopologyKey(layer: EffectLayer) {
  return getEffectLayerAddon(layer.type).runtime.getTopologyKey(layer as never);
}

function getTopologyKey(state: EditorSkyboxSyncState) {
  return JSON.stringify({
    geometry: state.skyGeometryType,
    layers: state.effectLayers.map(getLayerTopologyKey),
  });
}

function getPreviewLayerIds(
  previousPreviewBlendMode: EffectLayerBlendModePreview | null,
  nextPreviewBlendMode: EffectLayerBlendModePreview | null
) {
  return new Set(
    [previousPreviewBlendMode?.layerId, nextPreviewBlendMode?.layerId].filter(
      (layerId): layerId is string => Boolean(layerId)
    )
  );
}

export class EditorSkyboxSync {
  #options: EditorSkyboxSyncOptions;
  #previousState: EditorSkyboxSyncState | null = null;
  #previousTopologyKey = "";
  // Per layer, the params whose baked part the skybox currently shows.
  #applied = new Map<string, EffectLayer>();
  // Layers with a baked change not yet forwarded, and how many frames it has held still.
  #held = new Map<string, { layer: EffectLayer; stillFrames: number }>();
  #frame: number | null = null;

  constructor(options: EditorSkyboxSyncOptions) {
    this.#options = options;
  }

  prime(nextState: EditorSkyboxSyncState) {
    this.#previousState = nextState;
    this.#previousTopologyKey = getTopologyKey(nextState);
    this.#resetApplied(nextState.effectLayers);
  }

  sync(nextState: EditorSkyboxSyncState) {
    const nextTopologyKey = getTopologyKey(nextState);
    const shouldRebuild =
      !this.#previousState || this.#previousTopologyKey !== nextTopologyKey;

    if (shouldRebuild) {
      this.#options.onSkyGeometryChange(nextState.skyGeometryType);
      this.#options.skybox.setManifest(
        createSkyboxManifest(
          nextState.effectLayers,
          nextState.previewBlendMode,
          { type: nextState.skyGeometryType }
        )
      );
      this.#previousState = nextState;
      this.#previousTopologyKey = nextTopologyKey;
      this.#resetApplied(nextState.effectLayers);
      this.#options.onRender();
      return;
    }

    const previousState = this.#previousState;

    if (!previousState) {
      return;
    }

    const previousLayersById = new Map(
      previousState.effectLayers.map((layer) => [layer.id, layer])
    );
    const previewLayerIds = getPreviewLayerIds(
      previousState.previewBlendMode,
      nextState.previewBlendMode
    );
    let changed = false;

    nextState.effectLayers.forEach((layer) => {
      const previousLayer = previousLayersById.get(layer.id);

      if (!previousLayer) {
        return;
      }

      const previousBlendMode = getEffectiveBlendMode(
        previousLayer,
        previousState.previewBlendMode
      );
      const nextBlendMode = getEffectiveBlendMode(layer, nextState.previewBlendMode);
      const compositionChanged =
        previousLayer.opacity !== layer.opacity ||
        previousBlendMode !== nextBlendMode ||
        previewLayerIds.has(layer.id);

      if (compositionChanged) {
        this.#options.skybox.updateLayerComposition(layer.id, {
          blendMode: nextBlendMode,
          opacity: layer.opacity,
        });
        changed = true;
      }

      if (previousLayer.params === layer.params) {
        return;
      }

      this.#updateLayerParams(layer, nextState.previewBlendMode);
      changed = true;
    });

    this.#previousState = nextState;
    this.#previousTopologyKey = nextTopologyKey;

    if (changed) {
      this.#options.onRender();
    }
  }

  dispose() {
    if (this.#frame !== null) {
      (this.#options.cancelFrame ?? window.cancelAnimationFrame)(this.#frame);
      this.#frame = null;
    }

    this.#held.clear();
  }

  // Live params go straight to the skybox. A change to baked params is held back (the skybox keeps
  // its current bake) until it has stayed put for BAKED_PARAMS_SETTLE_FRAMES frames.
  #updateLayerParams(
    layer: EffectLayer,
    previewBlendMode: EffectLayerBlendModePreview | null
  ) {
    const { runtime } = getEffectLayerAddon(layer.type);
    const baked = runtime.bakedParams;
    const applied = this.#applied.get(layer.id);

    if (!baked || !applied || baked.key(layer.params as never) === baked.key(applied.params as never)) {
      this.#held.delete(layer.id);
      this.#forward(layer, previewBlendMode);
      return;
    }

    this.#held.set(layer.id, { layer, stillFrames: 0 });
    this.#forward(
      { ...layer, params: baked.hold(layer.params as never, applied.params as never) } as EffectLayer,
      previewBlendMode,
      false
    );
    this.#scheduleFrame();
  }

  #forward(
    layer: EffectLayer,
    previewBlendMode: EffectLayerBlendModePreview | null,
    applied = true
  ) {
    getEffectLayerAddon(layer.type).runtime.updateLayerParams(
      this.#options.skybox,
      layer as never,
      layerToManifestLayer(layer, previewBlendMode) as never
    );

    if (applied) {
      this.#applied.set(layer.id, layer);
    }
  }

  #scheduleFrame() {
    if (this.#frame !== null) {
      return;
    }

    this.#frame = (this.#options.requestFrame ?? window.requestAnimationFrame)(() => {
      this.#frame = null;
      this.#tick();
    });
  }

  #tick() {
    let forwarded = false;

    this.#held.forEach((held, layerId) => {
      held.stillFrames += 1;

      if (held.stillFrames < BAKED_PARAMS_SETTLE_FRAMES) {
        return;
      }

      this.#held.delete(layerId);
      this.#forward(held.layer, this.#previousState?.previewBlendMode ?? null);
      forwarded = true;
    });

    if (forwarded) {
      this.#options.onRender();
    }

    if (this.#held.size > 0) {
      this.#scheduleFrame();
    }
  }

  #resetApplied(effectLayers: EffectLayer[]) {
    this.#held.clear();
    this.#applied = new Map(effectLayers.map((layer) => [layer.id, layer]));
  }
}
