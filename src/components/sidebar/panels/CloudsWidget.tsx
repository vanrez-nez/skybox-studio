import * as THREE from "three";

import { Field, Select, Stack, Tabs } from "@tweakpad/ui/react";

import {
  ColorField,
  SliderField,
  ToggleField,
  type HistoryOptions,
} from "@/components/sidebar/fields";
import { TabPanel } from "@/components/common/tab-panel";
import { SectionSeparator } from "@/components/sidebar/section-stack";
import * as cloudsOps from "@/effects/layers/clouds/operations";
import {
  CLOUDS_FIELD_LIMITS,
  CLOUDS_LAYER_LIMITS,
  CLOUDS_ROOT_LIMITS,
  createDefaultCloudsState,
  type CloudsFieldNumericKey,
  type CloudsLayerNumericKey,
  type CloudsRootNumericKey,
  type CloudsState,
} from "@/effects/layers/clouds/state";
import {
  getEffectLayerAddon,
  type EffectLayer,
  type EffectLayerLightSource,
} from "@/effects/effect-layer";
import {
  DEFAULT_SKYBOX_CLOUDS_PARAMS,
  FULL_MOON_SKYBOX_CLOUDS_PARAMS,
  type SkyboxCloudLightParams,
  type VectorTuple,
} from "@/runtime";
import { useWorkspaceStore } from "@/store/app";
import { useSelectedLayerParams } from "@/store/use-selected-layer";
import { Widget } from "./Widget";

type LightName = "moon" | "sun";
type CloudLayerName = "cloudHigh" | "cloudLow";
type CloudsPresetId = "custom" | "day" | "full-moon";

const CLOUDS_PRESETS = [
  {
    id: "day",
    label: "Day",
    params: DEFAULT_SKYBOX_CLOUDS_PARAMS,
  },
  {
    id: "full-moon",
    label: "Full Moon",
    params: FULL_MOON_SKYBOX_CLOUDS_PARAMS,
  },
] as const satisfies ReadonlyArray<{
  id: Exclude<CloudsPresetId, "custom">;
  label: string;
  params: CloudsState;
}>;

function getMatchingCloudsPresetId(clouds: CloudsState): CloudsPresetId {
  return (
    CLOUDS_PRESETS.find(
      (preset) => JSON.stringify(clouds) === JSON.stringify(preset.params),
    )?.id ?? "custom"
  );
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

function directionToAngles(direction: VectorTuple) {
  const length = Math.hypot(direction[0], direction[1], direction[2]) || 1;
  const x = direction[0] / length;
  const y = direction[1] / length;
  const z = direction[2] / length;
  const elevation = THREE.MathUtils.radToDeg(
    Math.asin(Math.max(-1, Math.min(1, y))),
  );
  const rawAzimuth = THREE.MathUtils.radToDeg(Math.atan2(x, z));
  const azimuth = ((rawAzimuth % 360) + 360) % 360;
  return { azimuth, elevation };
}

function directionFromAngles(elevation: number, azimuth: number): VectorTuple {
  const elevationRad = THREE.MathUtils.degToRad(elevation);
  const azimuthRad = THREE.MathUtils.degToRad(azimuth);
  const horizontal = Math.cos(elevationRad);
  return [
    horizontal * Math.sin(azimuthRad),
    Math.sin(elevationRad),
    horizontal * Math.cos(azimuthRad),
  ];
}

/**
 * Light-source info via the addon capability — the widget has no per-type
 * knowledge; any layer whose addon implements getLightSource is linkable.
 */
function lightSourceForLayer(
  layer: EffectLayer,
): EffectLayerLightSource | null {
  return getEffectLayerAddon(layer.type).getLightSource?.(layer) ?? null;
}

export function CloudsWidget() {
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
  const clouds =
    useSelectedLayerParams<CloudsState>("clouds") ?? createDefaultCloudsState();

  const update = (
    operation: (params: CloudsState) => CloudsState,
    options?: HistoryOptions,
  ) =>
    updateSelectedLayerParams(
      (params) => operation(params as CloudsState),
      options,
    );

  const references = effectLayers.filter(
    (layer) =>
      layer.id !== selectedLayerId &&
      Boolean(getEffectLayerAddon(layer.type).getLightSource),
  );

  const linkedLightSource = (
    light: SkyboxCloudLightParams,
  ): EffectLayerLightSource | null => {
    const target = light.directionLayerId
      ? references.find((layer) => layer.id === light.directionLayerId)
      : null;
    return target ? lightSourceForLayer(target) : null;
  };

  const effectiveLightDirection = (
    light: SkyboxCloudLightParams,
  ): VectorTuple => {
    return linkedLightSource(light)?.direction ?? light.direction;
  };

  const setLightAngle = (
    lightName: LightName,
    key: "azimuth" | "elevation",
    value: number,
    options?: HistoryOptions,
  ) => {
    const angles = directionToAngles(
      effectiveLightDirection(clouds[lightName]),
    );
    update(
      (params) =>
        cloudsOps.setLightDirection(
          params,
          lightName,
          directionFromAngles(
            key === "elevation" ? value : angles.elevation,
            key === "azimuth" ? value : angles.azimuth,
          ),
        ),
      options,
    );
  };

  const renderLight = (lightName: LightName, label: string) => {
    const light = clouds[lightName];
    const source = linkedLightSource(light);
    const effectiveDirection = effectiveLightDirection(light);
    const angles = directionToAngles(effectiveDirection);
    const linked = Boolean(light.directionLayerId);

    return (
      <Field legend={label} legendScale="field">
        <Stack gap={2} slot="group">
          <Select
            label="Direction reference"
            onValueChange={(event) => {
              const value = String(event.detail.value);
              const target = references.find((layer) => layer.id === value);
              update((params) =>
                cloudsOps.setLightReference(
                  params,
                  lightName,
                  value === "manual" ? null : value,
                  value === "manual"
                    ? {
                        // Bake the linked source's effective look so the frame
                        // before/after unlinking is identical.
                        direction: effectiveDirection,
                        ...(source
                          ? {
                              intensity:
                                light.intensity * source.intensityScale,
                              ...(source.rendersOwnDisc ? { disc: false } : {}),
                            }
                          : {}),
                      }
                    : target
                      ? { direction: lightSourceForLayer(target)?.direction }
                      : undefined,
                ),
              );
            }}
            value={light.directionLayerId ?? "manual"}
            variant="inline"
            copyable={false}
          >
            <option value="manual">Manual</option>
            {references.map((layer) => (
              <option
                disabled={!lightSourceForLayer(layer)}
                key={layer.id}
                value={layer.id}
              >
                {layer.name} ({layer.type})
              </option>
            ))}
          </Select>
          <NumericSlider
            disabled={linked}
            label="Elevation"
            max={90}
            min={-20}
            onChange={(value, options) =>
              setLightAngle(lightName, "elevation", value, options)
            }
            step={0.1}
            value={angles.elevation}
          />
          <NumericSlider
            disabled={linked}
            label="Azimuth"
            max={360}
            min={0}
            onChange={(value, options) =>
              setLightAngle(lightName, "azimuth", value, options)
            }
            step={0.1}
            value={angles.azimuth}
          />
          {/* A linked light source scales the intensity; the Field's description shows the
              effective value under the row. */}
          <Field
            description={
              source && source.intensityScale !== 1
                ? `× ${source.intensityScale.toFixed(2)} = ${(
                    light.intensity * source.intensityScale
                  ).toFixed(2)}`
                : undefined
            }
          >
            <NumericSlider
              label="Intensity"
              max={100}
              min={0}
              onChange={(value, options) =>
                update(
                  (params) =>
                    cloudsOps.setLightIntensity(params, lightName, value),
                  options,
                )
              }
              step={0.05}
              value={light.intensity}
            />
          </Field>
          <ColorField
            label="Tint"
            onChange={(color) =>
              update(
                (params) => cloudsOps.setLightTint(params, lightName, color),
                { history: "skip" },
              )
            }
            onChangeEnd={commitHistoryTransaction}
            onChangeStart={beginHistoryTransaction}
            value={light.tint}
          />
          <ToggleField
            checked={source?.rendersOwnDisc ? false : light.disc}
            disabled={Boolean(source?.rendersOwnDisc)}
            onCheckedChange={(checked) =>
              update((params) =>
                cloudsOps.setLightDisc(params, lightName, checked),
              )
            }
          >
            Disc
          </ToggleField>
        </Stack>
      </Field>
    );
  };

  const renderCloudLayer = (layerName: CloudLayerName, label: string) => {
    const layer = clouds[layerName];
    const controls: Array<{ key: CloudsLayerNumericKey; label: string }> = [
      { key: "altitude", label: "Altitude" },
      { key: "featureSize", label: "Feature size" },
      { key: "speed", label: "Speed" },
      { key: "morphBlend", label: "Morph blend" },
      { key: "morphScale", label: "Morph scale" },
      { key: "morphSpeed", label: "Morph speed" },
      { key: "coverage", label: "Coverage" },
      { key: "density", label: "Density" },
      { key: "phaseG", label: "Phase g" },
      { key: "backScatter", label: "Back scatter" },
    ];

    return (
      <Field legend={label} legendScale="field">
        <Stack gap={2} slot="group">
          <ToggleField
            checked={layer.enabled}
            onCheckedChange={(checked) =>
              update((params) =>
                cloudsOps.setCloudLayerEnabled(params, layerName, checked),
              )
            }
          >
            Enabled
          </ToggleField>
          {controls.map(({ key, label: controlLabel }) => (
            <NumericSlider
              key={key}
              label={controlLabel}
              onChange={(value, options) =>
                update(
                  (params) =>
                    cloudsOps.setCloudLayerParameter(
                      params,
                      layerName,
                      key,
                      value,
                    ),
                  options,
                )
              }
              // Optional fields (back scatter) are absent from older documents.
              value={layer[key] ?? 0}
              {...CLOUDS_LAYER_LIMITS[key]}
            />
          ))}
        </Stack>
      </Field>
    );
  };

  const atmosphereControls: Array<{
    key: CloudsRootNumericKey;
    label: string;
  }> = [
    { key: "kr", label: "Kr" },
    { key: "km", label: "Km" },
    { key: "mieDirectionalG", label: "Mie g" },
    { key: "samples", label: "Samples" },
    { key: "eyeHeight", label: "Eye height" },
    { key: "mistDensity", label: "Mist density" },
    { key: "mistHeight", label: "Mist height" },
    { key: "exposure", label: "HDR exposure" },
  ];

  const fieldControls: Array<{
    key: CloudsFieldNumericKey;
    label: string;
  }> = [
    { key: "size", label: "Resolution" },
    { key: "tiles", label: "Cells per tile" },
    { key: "octaves", label: "Octaves" },
    { key: "persistence", label: "Persistence" },
    { key: "seed", label: "Seed" },
  ];

  return (
    <Widget title="Clouds" value="clouds">
      <Select
        label="Preset"
        onValueChange={(event) => {
          const value = String(event.detail.value);

          if (value === "custom") {
            return;
          }

          const preset = CLOUDS_PRESETS.find((entry) => entry.id === value);

          if (preset) {
            update((params) => cloudsOps.applyPreset(params, preset.params));
          }
        }}
        value={getMatchingCloudsPresetId(clouds)}
        variant="inline"
        copyable={false}
      >
        {CLOUDS_PRESETS.map((preset) => (
          <option key={preset.id} value={preset.id}>
            {preset.label}
          </option>
        ))}
        <option value="custom">Custom</option>
      </Select>
      <Select
        label="Motion"
        onValueChange={(event) =>
          update((params) =>
            cloudsOps.setMotionMode(
              params,
              event.detail.value as CloudsState["motionMode"],
            ),
          )
        }
        value={clouds.motionMode}
        variant="inline"
        copyable={false}
      >
        <option value="static">Static</option>
        <option value="dynamic">Dynamic</option>
      </Select>

      <SectionSeparator />

      <Tabs defaultValue="atmosphere" fullWidth label="Clouds sections">
        <button slot="tab" value="atmosphere">
          Air
        </button>
        <button slot="tab" value="lights">
          Lights
        </button>
        <button slot="tab" value="clouds">
          Clouds
        </button>
        <button slot="tab" value="field">
          Field
        </button>

        <TabPanel value="atmosphere">
          <Stack gap={2}>
            {atmosphereControls.map(({ key, label }) => (
              <NumericSlider
                key={key}
                label={label}
                onChange={(value, options) =>
                  update(
                    (params) => cloudsOps.setRootParameter(params, key, value),
                    options,
                  )
                }
                value={clouds[key]}
                {...CLOUDS_ROOT_LIMITS[key]}
              />
            ))}
          </Stack>
        </TabPanel>

        <TabPanel value="lights">
          <Stack gap={4}>
            {renderLight("sun", "Sun")}
            {renderLight("moon", "Moon")}
          </Stack>
        </TabPanel>

        <TabPanel value="clouds">
          <Stack gap={4}>
            {renderCloudLayer("cloudLow", "Low layer")}
            {renderCloudLayer("cloudHigh", "High layer")}
          </Stack>
        </TabPanel>

        <TabPanel value="field">
          <Stack gap={2}>
            {fieldControls.map(({ key, label }) => (
              <NumericSlider
                key={key}
                label={label}
                onChange={(value, options) =>
                  update(
                    (params) => cloudsOps.setFieldParameter(params, key, value),
                    options,
                  )
                }
                value={clouds.field[key]}
                {...CLOUDS_FIELD_LIMITS[key]}
              />
            ))}
            <ToggleField
              checked={clouds.debugLayers}
              onCheckedChange={(checked) =>
                update((params) => cloudsOps.setDebugLayers(params, checked))
              }
            >
              Debug layers
            </ToggleField>
          </Stack>
        </TabPanel>
      </Tabs>
    </Widget>
  );
}
