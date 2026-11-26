import { Select } from "@tweakpad/ui/react";

import {
  ColorField,
  NumberField,
  SliderField,
} from "@/components/sidebar/fields";
import { Section, SectionStack } from "@/components/sidebar/section-stack";
import { GradientStopEditor } from "./GradientStopEditor";
import { Widget } from "./Widget";
import { IMAGE_PLACEMENT_ELEVATION_LIMIT } from "@/runtime/image-placement-transform";
import {
  positionFromSpot,
  radiusScaleFromSpot,
  spotFromPosition,
} from "@/runtime/spot-transform";
import * as spotOps from "@/effects/layers/spot/operations";
import {
  createDefaultSpotState,
  type SpotColorMode,
  type SpotLightParameterKey,
  type SpotState,
} from "@/effects/layers/spot/state";
import type { GradientStop } from "@/effects/layers/primitives";
import { useWorkspaceStore } from "@/store/app";
import { useSelectedLayerParams } from "@/store/use-selected-layer";

type SpotLightControl = {
  label: string;
  max: number;
  min: number;
  parameterKey: SpotLightParameterKey;
  step: number;
};

const SPOT_LIGHT_CONTROLS: Array<{
  controls: SpotLightControl[];
  label: string;
}> = [
  {
    label: "Core and glare",
    controls: [
      {
        parameterKey: "brightness",
        label: "Brightness",
        min: 0,
        max: 4,
        step: 0.01,
      },
      {
        parameterKey: "coreRadius",
        label: "Core radius",
        min: 0.01,
        max: 0.7,
        step: 0.001,
      },
      {
        parameterKey: "coreSoftness",
        label: "Core softness",
        min: 0.4,
        max: 6,
        step: 0.01,
      },
      {
        parameterKey: "glareSize",
        label: "Glare size",
        min: 0.03,
        max: 1.1,
        step: 0.001,
      },
      {
        parameterKey: "glareStrength",
        label: "Glare strength",
        min: 0,
        max: 1.4,
        step: 0.001,
      },
    ],
  },
  {
    label: "Glow",
    controls: [
      {
        parameterKey: "glowSize",
        label: "Size",
        min: 0.05,
        max: 1.4,
        step: 0.001,
      },
      {
        parameterKey: "glowStrength",
        label: "Strength",
        min: 0,
        max: 1,
        step: 0.001,
      },
    ],
  },
  {
    label: "Spectral halo",
    controls: [
      {
        parameterKey: "haloRadius",
        label: "Radius",
        min: 0.04,
        max: 1,
        step: 0.001,
      },
      {
        parameterKey: "haloInnerWidth",
        label: "Inner width",
        min: 0.003,
        max: 0.09,
        step: 0.001,
      },
      {
        parameterKey: "haloOuterWidth",
        label: "Outer width",
        min: 0.01,
        max: 0.24,
        step: 0.001,
      },
      {
        parameterKey: "haloStrength",
        label: "Strength",
        min: 0,
        max: 1.4,
        step: 0.001,
      },
      {
        parameterKey: "dispersion",
        label: "Dispersion",
        min: 0,
        max: 1,
        step: 0.001,
      },
    ],
  },
  {
    label: "Sun dogs",
    controls: [
      {
        parameterKey: "dogStrength",
        label: "Strength",
        min: 0,
        max: 1.8,
        step: 0.001,
      },
      {
        parameterKey: "dogSpread",
        label: "Spread",
        min: 0.015,
        max: 0.18,
        step: 0.001,
      },
      {
        parameterKey: "dogStretch",
        label: "Tail",
        min: 0,
        max: 0.55,
        step: 0.001,
      },
    ],
  },
];

const SPOT_LIGHT_SECTIONS = SPOT_LIGHT_CONTROLS.map((group) => group.label);

export function SpotWidget() {
  const beginHistoryTransaction = useWorkspaceStore(
    (state) => state.beginHistoryTransaction,
  );
  const commitHistoryTransaction = useWorkspaceStore(
    (state) => state.commitHistoryTransaction,
  );
  const updateSelectedLayerParams = useWorkspaceStore(
    (state) => state.updateSelectedLayerParams,
  );
  const spot =
    useSelectedLayerParams<SpotState>("spot") ?? createDefaultSpotState();
  const getLatestSpot = (): SpotState | null => {
    const state = useWorkspaceStore.getState();
    const layer = state.effectLayers.find(
      (effectLayer) => effectLayer.id === state.selectedLayerId,
    );

    return layer?.type === "spot" ? (layer.params as SpotState) : null;
  };
  const update = (
    operation: (params: SpotState) => SpotState,
    options?: { history?: "checkpoint" | "skip" },
  ) =>
    updateSelectedLayerParams(
      (params) => operation(params as SpotState),
      options,
    );

  const updatePosition = (axis: "x" | "y", value: number) => {
    const latestSpot = getLatestSpot();

    if (!latestSpot) {
      return;
    }

    const nextPosition = { ...positionFromSpot(latestSpot), [axis]: value };

    update((params) =>
      spotOps.setSpotPosition(
        params,
        spotFromPosition(latestSpot, nextPosition).centerDirection,
      ),
    );
  };
  const position = positionFromSpot(spot);

  return (
    <Widget title="Spot" value="spot">
      <NumberField
        label="Position X"
        max={180}
        min={-180}
        onInteractionEnd={commitHistoryTransaction}
        onInteractionStart={beginHistoryTransaction}
        onValueChange={(value) => updatePosition("x", value)}
        precision={1}
        step={1}
        value={position.x}
      />
      <NumberField
        label="Position Y"
        max={IMAGE_PLACEMENT_ELEVATION_LIMIT}
        min={-IMAGE_PLACEMENT_ELEVATION_LIMIT}
        onInteractionEnd={commitHistoryTransaction}
        onInteractionStart={beginHistoryTransaction}
        onValueChange={(value) => updatePosition("y", value)}
        precision={1}
        step={1}
        value={position.y}
      />
      <NumberField
        label="Radius"
        min={0.01}
        onInteractionEnd={commitHistoryTransaction}
        onInteractionStart={beginHistoryTransaction}
        onValueChange={(radiusScale) =>
          update((params) => spotOps.setSpotRadiusScale(params, radiusScale))
        }
        precision={2}
        step={0.1}
        value={radiusScaleFromSpot(spot)}
      />

      <Select
        label="Mode"
        onValueChange={(event) =>
          update((params) =>
            spotOps.setSpotColorMode(
              params,
              String(event.detail.value) as SpotColorMode,
            ),
          )
        }
        value={spot.colorMode}
        variant="inline"
        copyable={false}
      >
        <option value="gradient">Gradient</option>
        <option value="light">Light</option>
      </Select>

      {spot.colorMode === "gradient" ? (
        <GradientStopEditor
          getLatestStops={() => getLatestSpot()?.stops ?? []}
          noun="Spot"
          onAddStop={(
            stop: Omit<GradientStop, "id" | "midpoint"> & { midpoint?: number },
          ) => update((params) => spotOps.addSpotStop(params, stop))}
          onInteractionEnd={commitHistoryTransaction}
          onInteractionStart={beginHistoryTransaction}
          onRemoveStop={(id) =>
            update((params) => spotOps.removeSpotStop(params, id))
          }
          onSelectStop={(id) =>
            update((params) => spotOps.selectSpotStop(params, id), {
              history: "skip",
            })
          }
          onUpdateStop={(id, stopUpdate, options) =>
            update(
              (params) => spotOps.updateSpotStop(params, id, stopUpdate),
              options,
            )
          }
          selectedStopId={spot.selectedStopId}
          stops={spot.stops}
        />
      ) : (
        <>
          <ColorField
            label="Color"
            onChange={(color) =>
              update((params) => spotOps.setSpotLightColor(params, color), {
                history: "skip",
              })
            }
            onChangeEnd={commitHistoryTransaction}
            onChangeStart={beginHistoryTransaction}
            value={spot.lightColor}
          />
          <SectionStack values={SPOT_LIGHT_SECTIONS}>
            {SPOT_LIGHT_CONTROLS.map((group) => (
              <Section
                key={group.label}
                title={group.label}
                value={group.label}
              >
                {group.controls.map((control) => (
                  <SliderField
                    format={{ maximumFractionDigits: 2 }}
                    key={control.parameterKey}
                    label={control.label}
                    max={control.max}
                    min={control.min}
                    onInteractionEnd={commitHistoryTransaction}
                    onInteractionStart={beginHistoryTransaction}
                    onValueChange={(value, options) =>
                      update(
                        (params) =>
                          spotOps.setSpotLightParameter(
                            params,
                            control.parameterKey,
                            value,
                          ),
                        options,
                      )
                    }
                    step={control.step}
                    value={spot[control.parameterKey]}
                  />
                ))}
              </Section>
            ))}
          </SectionStack>
        </>
      )}
    </Widget>
  );
}
