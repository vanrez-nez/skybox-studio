import { NumberField } from "@/components/sidebar/fields";
import { GradientStopEditor } from "./GradientStopEditor";
import { Widget } from "./Widget";
import {
  createDefaultGradientState,
  type GradientState,
} from "@/effects/layers/gradient/state";
import * as gradientOps from "@/effects/layers/gradient/operations";
import type { GradientStop } from "@/effects/layers/primitives";
import { useWorkspaceStore } from "@/store/app";
import { useSelectedLayerParams } from "@/store/use-selected-layer";

function normalizeRotation(rotation: number) {
  return ((Math.round(rotation) % 360) + 360) % 360;
}

export function GradientWidget() {
  const beginHistoryTransaction = useWorkspaceStore(
    (state) => state.beginHistoryTransaction,
  );
  const commitHistoryTransaction = useWorkspaceStore(
    (state) => state.commitHistoryTransaction,
  );
  const updateSelectedLayerParams = useWorkspaceStore(
    (state) => state.updateSelectedLayerParams,
  );
  const gradient =
    useSelectedLayerParams<GradientState>("gradient") ??
    createDefaultGradientState();

  const getLatestStops = (): GradientStop[] => {
    const state = useWorkspaceStore.getState();
    const layer = state.effectLayers.find(
      (effectLayer) => effectLayer.id === state.selectedLayerId,
    );

    return layer?.type === "gradient"
      ? (layer.params as GradientState).stops
      : [];
  };

  return (
    <Widget title="Gradient" value="gradient">
      <NumberField
        label="Rotation"
        onInteractionEnd={commitHistoryTransaction}
        onInteractionStart={beginHistoryTransaction}
        onValueChange={(rotation) =>
          updateSelectedLayerParams((params) =>
            gradientOps.setGradientRotation(
              params as GradientState,
              normalizeRotation(rotation),
            ),
          )
        }
        precision={0}
        step={1}
        value={normalizeRotation(gradient.rotation)}
      />

      <GradientStopEditor
        getLatestStops={getLatestStops}
        noun="Gradient"
        onAddStop={(stop) =>
          updateSelectedLayerParams((params) =>
            gradientOps.addGradientStop(params as GradientState, stop),
          )
        }
        onInteractionEnd={commitHistoryTransaction}
        onInteractionStart={beginHistoryTransaction}
        onRemoveStop={(id) =>
          updateSelectedLayerParams((params) =>
            gradientOps.removeGradientStop(params as GradientState, id),
          )
        }
        onSelectStop={(id) =>
          updateSelectedLayerParams(
            (params) =>
              gradientOps.selectGradientStop(params as GradientState, id),
            { history: "skip" },
          )
        }
        onUpdateStop={(id, update, options) =>
          updateSelectedLayerParams(
            (params) =>
              gradientOps.updateGradientStop(
                params as GradientState,
                id,
                update,
              ),
            options,
          )
        }
        selectedStopId={gradient.selectedStopId}
        stops={gradient.stops}
      />
    </Widget>
  );
}
