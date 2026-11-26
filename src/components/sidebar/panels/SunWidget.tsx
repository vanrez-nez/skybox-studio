import { Button, Select } from "@tweakpad/ui/react";

import {
  NumberField,
  SliderField,
  type HistoryOptions,
} from "@/components/sidebar/fields";
import { Section, SectionStack } from "@/components/sidebar/section-stack";
import { Widget } from "./Widget";
import { IMAGE_PLACEMENT_ELEVATION_LIMIT } from "@/runtime/image-placement-transform";
import {
  positionFromSun,
  radiusScaleFromSun,
  sunFromPosition,
} from "@/runtime/sun-transform";
import {
  getEffectLayerAddon,
  type EffectLayer,
  type EffectLayerLightSource,
} from "@/effects/effect-layer";
import * as sunOps from "@/effects/layers/sun/operations";
import {
  createDefaultSunState,
  SUN_PARAMETER_LIMITS,
  type SunNumericParameterKey,
  type SunState,
} from "@/effects/layers/sun/state";
import { useWorkspaceStore } from "@/store/app";
import { useSelectedLayerParams } from "@/store/use-selected-layer";

type SunControl = {
  label: string;
  parameterKey: SunNumericParameterKey;
};

const SUN_SECTIONS = ["Aureole", "Corona", "Eclipse"];

const SUN_CONTROL_GROUPS: Array<{ controls: SunControl[]; label: string }> = [
  {
    label: "Aureole",
    controls: [
      { parameterKey: "aureoleStrength", label: "Strength" },
      { parameterKey: "aureoleReach", label: "Reach" },
    ],
  },
  {
    label: "Corona",
    controls: [
      { parameterKey: "coronaGain", label: "Gain" },
      { parameterKey: "coronaStructure", label: "Structure" },
    ],
  },
];

/**
 * A layer qualifies as an eclipse occluder when its addon exposes a
 * light-source descriptor with a real disc (angularRadius > 0) — the
 * occlusion model is meaningless for point sources. Registry-driven: any
 * future disc-bearing layer becomes an occluder for free.
 */
function occluderSourceForLayer(
  layer: EffectLayer,
): EffectLayerLightSource | null {
  const source =
    getEffectLayerAddon(layer.type).getLightSource?.(layer) ?? null;

  return source && source.angularRadius > 0 ? source : null;
}

function SunSlider({
  label,
  onInteractionEnd,
  onInteractionStart,
  onValueChange,
  parameterKey,
  value,
}: SunControl & {
  onInteractionEnd: () => void;
  onInteractionStart: () => void;
  onValueChange: (
    parameterKey: SunNumericParameterKey,
    value: number,
    options?: HistoryOptions,
  ) => void;
  value: number;
}) {
  const limits = SUN_PARAMETER_LIMITS[parameterKey];

  return (
    <SliderField
      format={{ maximumFractionDigits: 2 }}
      label={label}
      max={limits.max}
      min={limits.min}
      onInteractionEnd={onInteractionEnd}
      onInteractionStart={onInteractionStart}
      onValueChange={(nextValue, options) =>
        onValueChange(parameterKey, nextValue, options)
      }
      step={limits.step}
      value={value}
    />
  );
}

export function SunWidget() {
  const beginHistoryTransaction = useWorkspaceStore(
    (state) => state.beginHistoryTransaction,
  );
  const commitHistoryTransaction = useWorkspaceStore(
    (state) => state.commitHistoryTransaction,
  );
  const effectLayers = useWorkspaceStore((state) => state.effectLayers);
  const selectedLayerId = useWorkspaceStore((state) => state.selectedLayerId);
  const updateSelectedLayerParams = useWorkspaceStore(
    (state) => state.updateSelectedLayerParams,
  );
  const sun =
    useSelectedLayerParams<SunState>("sun") ?? createDefaultSunState();

  const getLatestSun = (): SunState | null => {
    const state = useWorkspaceStore.getState();
    const layer = state.effectLayers.find(
      (effectLayer) => effectLayer.id === state.selectedLayerId,
    );

    return layer?.type === "sun" ? (layer.params as SunState) : null;
  };

  const setSunNumericParameter = (
    parameter: SunNumericParameterKey,
    value: number,
    options?: HistoryOptions,
  ) =>
    updateSelectedLayerParams(
      (params) =>
        sunOps.setSunNumericParameter(params as SunState, parameter, value),
      options,
    );
  const setSunPosition = (centerDirection: [number, number, number]) =>
    updateSelectedLayerParams((params) =>
      sunOps.setSunPosition(params as SunState, centerDirection),
    );
  const setSunRadiusScale = (radiusScale: number) =>
    updateSelectedLayerParams((params) =>
      sunOps.setSunRadiusScale(params as SunState, radiusScale),
    );
  const rerollCorona = () =>
    updateSelectedLayerParams((params) =>
      sunOps.setSunCorona(
        params as SunState,
        Math.random() * 100,
        Math.random() * Math.PI,
      ),
    );
  const setSunOccluderReference = (occluderLayerId: string | null) =>
    updateSelectedLayerParams((params) =>
      sunOps.setSunOccluderReference(params as SunState, occluderLayerId),
    );

  const occluderCandidates = effectLayers.filter(
    (layer) =>
      layer.id !== selectedLayerId &&
      Boolean(getEffectLayerAddon(layer.type).getLightSource),
  );

  const updatePosition = (axis: "x" | "y", value: number) => {
    const latestSun = getLatestSun();

    if (!latestSun) {
      return;
    }

    const nextPosition = { ...positionFromSun(latestSun), [axis]: value };

    setSunPosition(sunFromPosition(latestSun, nextPosition).centerDirection);
  };
  const position = positionFromSun(sun);

  return (
    <Widget title="Sun" value="sun">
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
        onValueChange={setSunRadiusScale}
        precision={2}
        step={0.1}
        value={radiusScaleFromSun(sun)}
      />

      <SunSlider
        label="Exposure"
        onInteractionEnd={commitHistoryTransaction}
        onInteractionStart={beginHistoryTransaction}
        onValueChange={setSunNumericParameter}
        parameterKey="exposure"
        value={sun.exposure}
      />

      <SectionStack values={SUN_SECTIONS}>
        {SUN_CONTROL_GROUPS.map((group) => (
          <Section key={group.label} title={group.label} value={group.label}>
            {group.controls.map((control) => (
              <SunSlider
                key={control.parameterKey}
                label={control.label}
                onInteractionEnd={commitHistoryTransaction}
                onInteractionStart={beginHistoryTransaction}
                onValueChange={setSunNumericParameter}
                parameterKey={control.parameterKey}
                value={sun[control.parameterKey]}
              />
            ))}
            {group.label === "Corona" ? (
              <Button onClick={rerollCorona} size="sm" variant="outline">
                New corona
              </Button>
            ) : null}
          </Section>
        ))}
        <Section title="Eclipse" value="Eclipse">
          <Select
            label="Occluder"
            onValueChange={(event) => {
              const value = String(event.detail.value);

              setSunOccluderReference(value === "none" ? null : value);
            }}
            value={sun.occluderLayerId ?? "none"}
            variant="inline"
            copyable={false}
          >
            <option value="none">None</option>
            {occluderCandidates.map((layer) => (
              <option
                disabled={!occluderSourceForLayer(layer)}
                key={layer.id}
                value={layer.id}
              >
                {layer.name} ({layer.type})
              </option>
            ))}
          </Select>
        </Section>
      </SectionStack>
    </Widget>
  );
}
