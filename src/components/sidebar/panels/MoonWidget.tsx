import {
  DescriptionList,
  DescriptionListItem,
  Select,
  Stack,
  Tabs,
} from "@tweakpad/ui/react";

import {
  ColorField,
  NumberField,
  SliderField,
  ToggleField,
  type HistoryOptions,
} from "@/components/sidebar/fields";
import { getEffectLayerAddon } from "@/effects/effect-layer";
import * as moonOps from "@/effects/layers/moon/operations";
import {
  createDefaultMoonState,
  MOON_PLACEMENT_TRANSACTION_SCOPE,
  type MoonState,
} from "@/effects/layers/moon/state";
import type { SkyboxMoonResolutionMode, SkyboxMoonStyle } from "@/runtime";
import { useWorkspaceStore } from "@/store/app";
import { useSelectedLayerParams } from "@/store/use-selected-layer";
import { TabPanel } from "@/components/common/tab-panel";
import { SectionSeparator } from "@/components/sidebar/section-stack";
import { Widget } from "./Widget";

type NumberControl = {
  key: moonOps.MoonNumericKey;
  label: string;
  max: number;
  min: number;
  step: number;
};

const SURFACE_CONTROLS: NumberControl[] = [
  { key: "craterFreq", label: "Crater scale", min: 1.5, max: 18, step: 0.1 },
  {
    key: "craterDepth",
    label: "Crater depth",
    min: 0.001,
    max: 0.05,
    step: 0.0005,
  },
  { key: "maria", label: "Maria", min: 0, max: 1, step: 0.01 },
  { key: "mariaDepth", label: "Maria depth", min: 0, max: 0.02, step: 0.0005 },
  { key: "regolith", label: "Regolith", min: 0, max: 2, step: 0.01 },
  { key: "rays", label: "Ray systems", min: 0, max: 3, step: 0.01 },
];

const REALISTIC_LIGHT_CONTROLS: NumberControl[] = [
  { key: "exposure", label: "Exposure", min: 0.1, max: 8, step: 0.01 },
  {
    key: "shadowSoftness",
    label: "Terminator softness",
    min: 0,
    max: 1,
    step: 0.01,
  },
];

const CARTOON_LIGHT_CONTROLS: NumberControl[] = [
  {
    key: "cartoonLightIntensity",
    label: "Intensity",
    min: 0,
    max: 5,
    step: 0.01,
  },
  { key: "cartoonFill", label: "Fill", min: 0, max: 0.6, step: 0.005 },
  {
    key: "cartoonNightStrength",
    label: "Night strength",
    min: 0,
    max: 2.4,
    step: 0.01,
  },
  { key: "exposure", label: "Exposure", min: 0.1, max: 4, step: 0.01 },
];

const CARTOON_CONTROLS: NumberControl[] = [
  { key: "cartoonCraters", label: "Craters", min: 3, max: 64, step: 1 },
  {
    key: "cartoonCraterSize",
    label: "Crater size",
    min: 0.04,
    max: 0.6,
    step: 0.005,
  },
  {
    key: "cartoonWobble",
    label: "Outline wobble",
    min: 0,
    max: 0.8,
    step: 0.01,
  },
  { key: "cartoonRelief", label: "Relief", min: 0, max: 0.8, step: 0.01 },
  { key: "cartoonForm", label: "Ball gradient", min: 0, max: 1, step: 0.01 },
  { key: "cartoonSunLean", label: "Sun lean", min: 0, max: 1, step: 0.01 },
  { key: "cartoonOutline", label: "Outline", min: 0, max: 1, step: 0.01 },
  {
    key: "cartoonSoftness",
    label: "Edge softness",
    min: 0,
    max: 0.3,
    step: 0.005,
  },
  {
    key: "cartoonShadowSize",
    label: "Shadow size",
    min: 0,
    max: 3,
    step: 0.01,
  },
  { key: "cartoonEdgeGlow", label: "Edge glow", min: 0, max: 1.5, step: 0.01 },
];

const CARTOON_SHARED_CONTROLS: NumberControl[] = [
  { key: "maria", label: "Maria", min: 0, max: 1, step: 0.01 },
];

function formatFor(step: number): Intl.NumberFormatOptions {
  if (step < 0.001)
    return { maximumFractionDigits: 4, minimumFractionDigits: 4 };
  if (step < 0.01)
    return { maximumFractionDigits: 3, minimumFractionDigits: 3 };
  return step >= 1
    ? { maximumFractionDigits: 0 }
    : { maximumFractionDigits: 2, minimumFractionDigits: 2 };
}

function NumericSlider({
  disabled = false,
  label,
  max,
  min,
  onChange,
  step,
  value,
}: {
  disabled?: boolean;
  label: string;
  max: number;
  min: number;
  onChange: (value: number, options?: HistoryOptions) => void;
  step: number;
  value: number;
}) {
  const beginHistoryTransaction = useWorkspaceStore(
    (state) => state.beginHistoryTransaction,
  );
  const commitHistoryTransaction = useWorkspaceStore(
    (state) => state.commitHistoryTransaction,
  );

  return (
    <SliderField
      disabled={disabled}
      format={formatFor(step)}
      label={label}
      max={max}
      min={min}
      onInteractionEnd={() => commitHistoryTransaction()}
      onInteractionStart={() => beginHistoryTransaction()}
      onValueChange={onChange}
      step={step}
      value={value}
    />
  );
}

export function MoonWidget() {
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
  const moon =
    useSelectedLayerParams<MoonState>("moon") ?? createDefaultMoonState();
  // Any light-source-capable layer can dynamically light this moon.
  const lightReferences = effectLayers.filter(
    (layer) =>
      layer.id !== selectedLayerId &&
      Boolean(getEffectLayerAddon(layer.type).getLightSource),
  );
  const lightLinked = Boolean(moon.lightLayerId);

  const update = (
    operation: (params: MoonState) => MoonState,
    options?: HistoryOptions,
  ) =>
    updateSelectedLayerParams(
      (params) => operation(params as MoonState),
      options,
    );

  const renderControls = (controls: NumberControl[]) =>
    controls.map((control) => (
      <NumericSlider
        key={control.key}
        onChange={(value, options) =>
          update(
            (params) =>
              moonOps.setMoonNumber(
                params,
                control.key,
                value,
                control.min,
                control.max,
              ),
            options,
          )
        }
        value={moon[control.key] as number}
        label={control.label}
        max={control.max}
        min={control.min}
        step={control.step}
      />
    ));

  const position = moonOps.positionFromMoon(moon);
  const updatePosition = (axis: "x" | "y", value: number) => {
    update((params) =>
      moonOps.setMoonPosition(params, {
        ...moonOps.positionFromMoon(params),
        [axis]: value,
      }),
    );
  };
  const beginPlacement = () =>
    beginHistoryTransaction(MOON_PLACEMENT_TRANSACTION_SCOPE);
  const commitPlacement = () =>
    commitHistoryTransaction(MOON_PLACEMENT_TRANSACTION_SCOPE);

  const isCartoon = moon.style === "cartoon";

  return (
    <Widget title="Moon" value="moon">
      <Select
        label="Style"
        onValueChange={(event) =>
          update((params) =>
            moonOps.setMoonStyle(
              params,
              String(event.detail.value) as SkyboxMoonStyle,
            ),
          )
        }
        value={moon.style}
        variant="inline"
        copyable={false}
      >
        <option value="realistic">Realistic</option>
        <option value="cartoon">Cartoon</option>
      </Select>

      <Select
        label="Resolution"
        onValueChange={(event) =>
          update((params) =>
            moonOps.setMoonResolutionMode(
              params,
              String(event.detail.value) as SkyboxMoonResolutionMode,
            ),
          )
        }
        value={String(moon.resolutionMode)}
        variant="inline"
        copyable={false}
      >
        <option value="auto">Auto</option>
        {[128, 256, 512, 1024, 2048].map((resolution) => (
          <option key={resolution} value={String(resolution)}>
            {resolution} × {resolution}
          </option>
        ))}
      </Select>

      <NumberField
        label="Position X"
        max={1}
        min={-1}
        onInteractionEnd={commitPlacement}
        onInteractionStart={beginPlacement}
        onValueChange={(value) => updatePosition("x", value)}
        step={0.01}
        value={position.x}
      />
      <NumberField
        label="Position Y"
        max={1}
        min={-1}
        onInteractionEnd={commitPlacement}
        onInteractionStart={beginPlacement}
        onValueChange={(value) => updatePosition("y", value)}
        step={0.01}
        value={position.y}
      />
      <NumberField
        label="Radius"
        min={0.01}
        onInteractionEnd={commitPlacement}
        onInteractionStart={beginPlacement}
        onValueChange={(value) =>
          update((params) => moonOps.setMoonRadiusScale(params, value), {
            history: "skip",
          })
        }
        precision={2}
        step={0.1}
        value={moonOps.radiusScaleFromMoon(moon)}
      />

      <Select
        label="Light reference"
        onValueChange={(event) => {
          const value = String(event.detail.value);

          update((params) =>
            moonOps.setMoonLightReference(
              params,
              value === "manual" ? null : value,
            ),
          );
        }}
        value={moon.lightLayerId ?? "manual"}
        variant="inline"
        copyable={false}
      >
        <option value="manual">Manual</option>
        {lightReferences.map((layer) => (
          <option key={layer.id} value={layer.id}>
            {layer.name} ({layer.type})
          </option>
        ))}
      </Select>
      <NumericSlider
        disabled={lightLinked}
        label="Phase"
        max={1}
        min={0}
        onChange={(value, options) =>
          update(
            (params) => moonOps.setMoonNumber(params, "phase", value, 0, 1),
            options,
          )
        }
        step={0.001}
        value={moon.phase}
      />
      <NumericSlider
        disabled={lightLinked}
        label="Sun tilt"
        max={1}
        min={-1}
        onChange={(value, options) =>
          update(
            (params) => moonOps.setMoonNumber(params, "sunTilt", value, -1, 1),
            options,
          )
        }
        step={0.01}
        value={moon.sunTilt}
      />
      {renderControls([
        {
          key: "bodyRotation",
          label: "Body rotation",
          min: -Math.PI,
          max: Math.PI,
          step: 0.005,
        },
        {
          key: "bodyTilt",
          label: "Body tilt",
          min: -1.2,
          max: 1.2,
          step: 0.005,
        },
      ])}

      <SectionSeparator />

      <Tabs
        defaultValue={isCartoon ? "cartoon" : "surface"}
        fullWidth
        key={moon.style}
        label="Moon settings"
      >
        {isCartoon ? (
          <button slot="tab" value="cartoon">
            Toon
          </button>
        ) : (
          <button slot="tab" value="surface">
            Land
          </button>
        )}
        <button slot="tab" value="light">
          Light
        </button>

        {!isCartoon ? (
          <TabPanel value="surface">
            <Stack gap={2}>{renderControls(SURFACE_CONTROLS)}</Stack>
          </TabPanel>
        ) : null}

        <TabPanel value="light">
          <Stack gap={2}>
            {!isCartoon ? (
              <DescriptionList>
                <DescriptionListItem label="Model">
                  Hapke · LRO/WAC 643 nm
                </DescriptionListItem>
              </DescriptionList>
            ) : null}
            {renderControls(
              isCartoon ? CARTOON_LIGHT_CONTROLS : REALISTIC_LIGHT_CONTROLS,
            )}
          </Stack>
        </TabPanel>

        {isCartoon ? (
          <TabPanel value="cartoon">
            <Stack gap={2}>
              <ToggleField
                checked={moon.cartoonCrop}
                onCheckedChange={(checked) =>
                  update((params) =>
                    moonOps.setMoonBoolean(params, "cartoonCrop", checked),
                  )
                }
              >
                Crop unlit side
              </ToggleField>
              {renderControls(CARTOON_CONTROLS)}
              {renderControls(CARTOON_SHARED_CONTROLS)}
              <ColorField
                label="Base color"
                onChange={(value) =>
                  update((params) =>
                    moonOps.setMoonColor(params, "baseColor", value),
                  )
                }
                value={moon.baseColor}
              />
              <ColorField
                label="Maria color"
                onChange={(value) =>
                  update((params) =>
                    moonOps.setMoonColor(params, "mareColor", value),
                  )
                }
                value={moon.mareColor}
              />
              <ColorField
                label="Night color"
                onChange={(value) =>
                  update((params) =>
                    moonOps.setMoonColor(params, "nightColor", value),
                  )
                }
                value={moon.nightColor}
              />
            </Stack>
          </TabPanel>
        ) : null}
      </Tabs>
    </Widget>
  );
}
