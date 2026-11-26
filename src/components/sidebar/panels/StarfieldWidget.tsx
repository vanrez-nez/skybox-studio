import starfieldQualityHelp from "@/help/starfield-quality.md?raw";
import { Field, Select, Stack, Tabs } from "@tweakpad/ui/react";

import { HelpHint } from "@/components/help/help-hint";
import {
  ColorField as ColorRow,
  SliderField,
  type HistoryOptions,
} from "@/components/sidebar/fields";
import { TabPanel } from "@/components/common/tab-panel";
import { SectionSeparator } from "@/components/sidebar/section-stack";
import type { SkyboxStarfieldClipParams } from "@/runtime/manifest";
import * as starfieldOps from "@/effects/layers/starfield/operations";
import {
  createDefaultStarfieldState,
  type StarfieldClipParameterKey,
  type StarfieldColor,
  type StarfieldNebulaColorKey,
  type StarfieldNebulaParameterKey,
  type StarfieldQuality,
  type StarfieldStarsParameterKey,
  type StarfieldState,
} from "@/effects/layers/starfield/state";
import type { StarfieldFieldAnchor } from "@/effects/layers/starfield/state";
import { useWorkspaceStore } from "@/store/app";
import { useSelectedLayerParams } from "@/store/use-selected-layer";
import { FieldGradientGroup } from "./field-gradient-group";
import { Widget } from "./Widget";

type StarfieldSliderProps<TParameter extends string> = {
  label: string;
  max: number;
  min: number;
  onChange: (
    parameter: TParameter,
    value: number,
    options?: HistoryOptions,
  ) => void;
  parameter: TParameter;
  step: number;
  value: number;
};

const CLIP_CONTROLS: Array<{
  label: string;
  max: number;
  min: number;
  parameter: StarfieldClipParameterKey;
  step: number;
}> = [
  {
    parameter: "azimuthCenterDeg",
    label: "Azimuth",
    min: -180,
    max: 180,
    step: 1,
  },
  {
    parameter: "altitudeCenterDeg",
    label: "Altitude",
    min: -90,
    max: 90,
    step: 1,
  },
  {
    parameter: "azimuthSpanDeg",
    label: "Azimuth span",
    min: 1,
    max: 360,
    step: 1,
  },
  {
    parameter: "altitudeSpanDeg",
    label: "Altitude span",
    min: 1,
    max: 180,
    step: 1,
  },
];

const CLIP_PRESETS = [
  {
    id: "disable",
    label: "Disable",
    clip: {
      azimuthCenterDeg: 0,
      altitudeCenterDeg: 0,
      azimuthSpanDeg: 360,
      altitudeSpanDeg: 180,
    },
  },
  {
    id: "upper-half",
    label: "Upper Half",
    clip: {
      azimuthCenterDeg: 0,
      altitudeCenterDeg: 45,
      azimuthSpanDeg: 360,
      altitudeSpanDeg: 90,
    },
  },
  {
    id: "bottom-half",
    label: "Bottom Half",
    clip: {
      azimuthCenterDeg: 0,
      altitudeCenterDeg: -45,
      azimuthSpanDeg: 360,
      altitudeSpanDeg: 90,
    },
  },
  {
    id: "front-half",
    label: "Front Half",
    clip: {
      azimuthCenterDeg: 0,
      altitudeCenterDeg: 0,
      azimuthSpanDeg: 180,
      altitudeSpanDeg: 180,
    },
  },
  {
    id: "back-half",
    label: "Back Half",
    clip: {
      azimuthCenterDeg: 180,
      altitudeCenterDeg: 0,
      azimuthSpanDeg: 180,
      altitudeSpanDeg: 180,
    },
  },
] as const satisfies ReadonlyArray<{
  clip: SkyboxStarfieldClipParams;
  id: string;
  label: string;
}>;

type ClipPresetId = (typeof CLIP_PRESETS)[number]["id"] | "custom";

const STAR_CONTROLS: Array<{
  label: string;
  max: number;
  min: number;
  parameter: StarfieldStarsParameterKey;
  step: number;
}> = [
  { parameter: "uDensity", label: "Density", min: 0, max: 2000, step: 1 },
  { parameter: "uStarSize", label: "Size", min: 0.01, max: 8, step: 0.01 },
  { parameter: "uSizeVar", label: "Size variance", min: 0, max: 1, step: 0.01 },
  {
    parameter: "uLargeStarRarity",
    label: "Large rarity",
    min: 0,
    max: 1,
    step: 0.01,
  },
  { parameter: "uBright", label: "Brightness", min: 0, max: 8, step: 0.01 },
  {
    parameter: "uBrightVar",
    label: "Brightness variance",
    min: 0,
    max: 1,
    step: 0.01,
  },
  { parameter: "uGlareSize", label: "Glare size", min: 0, max: 12, step: 0.01 },
  {
    parameter: "uGlareStr",
    label: "Glare strength",
    min: 0,
    max: 4,
    step: 0.01,
  },
  {
    parameter: "uGlareVar",
    label: "Glare variance",
    min: 0,
    max: 1,
    step: 0.01,
  },
  {
    parameter: "uColorVar",
    label: "Color variance",
    min: 0,
    max: 1,
    step: 0.01,
  },
  { parameter: "uSeed", label: "Seed", min: -1000, max: 1000, step: 1 },
];

const NEBULA_CONTROLS: Array<{
  label: string;
  max: number;
  min: number;
  parameter: StarfieldNebulaParameterKey;
  step: number;
}> = [
  {
    parameter: "uCoverage",
    label: "Coverage",
    min: 0.02,
    max: 0.98,
    step: 0.01,
  },
  { parameter: "uDensity", label: "Density", min: 0, max: 10, step: 0.01 },
  {
    parameter: "uSoftness",
    label: "Softness",
    min: 0.001,
    max: 2,
    step: 0.001,
  },
  { parameter: "uContrast", label: "Contrast", min: 0.05, max: 12, step: 0.01 },
  {
    parameter: "uBaseScale",
    label: "Base scale",
    min: 0.001,
    max: 100,
    step: 0.01,
  },
  { parameter: "uOctaves", label: "Octaves", min: 1, max: 8, step: 1 },
  { parameter: "uOpacity", label: "Opacity", min: 0, max: 1, step: 0.01 },
  {
    parameter: "uLightIntensity",
    label: "Light intensity",
    min: 0,
    max: 4,
    step: 0.01,
  },
  {
    parameter: "uLightFocus",
    label: "Light focus",
    min: 0.001,
    max: 8,
    step: 0.01,
  },
  {
    parameter: "uLightLining",
    label: "Light lining",
    min: 0,
    max: 4,
    step: 0.01,
  },
  {
    parameter: "uNebulaStrength",
    label: "Strength",
    min: 0,
    max: 20,
    step: 0.01,
  },
  {
    parameter: "uNebulaExposure",
    label: "Exposure",
    min: 0.001,
    max: 4,
    step: 0.01,
  },
  {
    parameter: "uColorWarpAmp",
    label: "Color warp amp",
    min: 0,
    max: 1,
    step: 0.001,
  },
  {
    parameter: "uColorWarpFreq",
    label: "Color warp freq",
    min: 0.001,
    max: 20,
    step: 0.01,
  },
  { parameter: "uSeed", label: "Seed", min: -1000, max: 1000, step: 0.1 },
];

const NEBULA_COLORS: Array<{
  label: string;
  parameter: StarfieldNebulaColorKey;
}> = [
  { parameter: "uCloudShadow", label: "Shadow" },
  { parameter: "uCloudCore", label: "Core" },
  { parameter: "uCloudHighlight", label: "Highlight" },
];

function colorToHex(color: StarfieldColor) {
  return `#${color
    .map((channel) =>
      Math.round(Math.min(1, Math.max(0, channel)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function hexToColor(hex: string): StarfieldColor {
  const value = hex.replace("#", "");

  if (!/^[0-9a-fA-F]{6}$/.test(value)) {
    return [1, 1, 1];
  }

  return [0, 2, 4].map(
    (offset) => Number.parseInt(value.slice(offset, offset + 2), 16) / 255,
  ) as StarfieldColor;
}

function getMatchingClipPresetId(
  clip: SkyboxStarfieldClipParams,
): ClipPresetId {
  return (
    CLIP_PRESETS.find((preset) =>
      CLIP_CONTROLS.every(
        (control) => clip[control.parameter] === preset.clip[control.parameter],
      ),
    )?.id ?? "custom"
  );
}

function StarfieldSlider<TParameter extends string>({
  label,
  max,
  min,
  onChange,
  parameter,
  step,
  value,
}: StarfieldSliderProps<TParameter>) {
  const beginHistoryTransaction = useWorkspaceStore(
    (state) => state.beginHistoryTransaction,
  );
  const commitHistoryTransaction = useWorkspaceStore(
    (state) => state.commitHistoryTransaction,
  );

  return (
    <SliderField
      format={{ maximumFractionDigits: 3 }}
      label={label}
      max={max}
      min={min}
      onInteractionEnd={() => commitHistoryTransaction()}
      onInteractionStart={() => beginHistoryTransaction()}
      onValueChange={(nextValue, options) =>
        onChange(parameter, nextValue, options)
      }
      step={step}
      value={value}
    />
  );
}

function ColorField({
  label,
  onChange,
  value,
}: {
  label: string;
  onChange: (color: StarfieldColor, options?: HistoryOptions) => void;
  value: StarfieldColor;
}) {
  const beginHistoryTransaction = useWorkspaceStore(
    (state) => state.beginHistoryTransaction,
  );
  const commitHistoryTransaction = useWorkspaceStore(
    (state) => state.commitHistoryTransaction,
  );

  return (
    <ColorRow
      label={label}
      onChange={(color) => onChange(hexToColor(color), { history: "skip" })}
      onChangeEnd={commitHistoryTransaction}
      onChangeStart={beginHistoryTransaction}
      value={colorToHex(value)}
    />
  );
}

export function StarfieldWidget() {
  const beginHistoryTransaction = useWorkspaceStore(
    (state) => state.beginHistoryTransaction,
  );
  const commitHistoryTransaction = useWorkspaceStore(
    (state) => state.commitHistoryTransaction,
  );
  const updateSelectedLayerParams = useWorkspaceStore(
    (state) => state.updateSelectedLayerParams,
  );
  const starfield =
    useSelectedLayerParams<StarfieldState>("starfield") ??
    createDefaultStarfieldState();
  const addAnchor = (anchor: Omit<StarfieldFieldAnchor, "id">) =>
    updateSelectedLayerParams((params) =>
      starfieldOps.addStarfieldFieldAnchor(params as StarfieldState, anchor),
    );
  const randomizeField = () =>
    updateSelectedLayerParams((params) =>
      starfieldOps.randomizeStarfieldField(params as StarfieldState),
    );
  const removeAnchor = (id: string) =>
    updateSelectedLayerParams((params) =>
      starfieldOps.removeStarfieldFieldAnchor(params as StarfieldState, id),
    );
  const resetField = () =>
    updateSelectedLayerParams((params) =>
      starfieldOps.resetStarfieldField(params as StarfieldState),
    );
  const selectAnchor = (id: string) =>
    updateSelectedLayerParams(
      (params) =>
        starfieldOps.selectStarfieldFieldAnchor(params as StarfieldState, id),
      { history: "skip" },
    );
  const setClip = (clip: SkyboxStarfieldClipParams, options?: HistoryOptions) =>
    updateSelectedLayerParams(
      (params) => starfieldOps.setStarfieldClip(params as StarfieldState, clip),
      options,
    );
  const setClipParameter = (
    parameter: StarfieldClipParameterKey,
    value: number,
    options?: HistoryOptions,
  ) =>
    updateSelectedLayerParams(
      (params) =>
        starfieldOps.setStarfieldClipParameter(
          params as StarfieldState,
          parameter,
          value,
        ),
      options,
    );
  const setFieldAmplitude = (amplitude: number, options?: HistoryOptions) =>
    updateSelectedLayerParams(
      (params) =>
        starfieldOps.setStarfieldFieldAmplitude(
          params as StarfieldState,
          amplitude,
        ),
      options,
    );
  const setFieldFrequency = (frequency: number, options?: HistoryOptions) =>
    updateSelectedLayerParams(
      (params) =>
        starfieldOps.setStarfieldFieldFrequency(
          params as StarfieldState,
          frequency,
        ),
      options,
    );
  const setFieldMode = (mode: StarfieldState["nebulaField"]["mode"]) =>
    updateSelectedLayerParams((params) =>
      starfieldOps.setStarfieldFieldMode(params as StarfieldState, mode),
    );
  const setFieldPower = (power: number, options?: HistoryOptions) =>
    updateSelectedLayerParams(
      (params) =>
        starfieldOps.setStarfieldFieldPower(params as StarfieldState, power),
      options,
    );
  const setNebulaColor = (
    parameter: StarfieldNebulaColorKey,
    color: StarfieldColor,
    options?: HistoryOptions,
  ) =>
    updateSelectedLayerParams(
      (params) =>
        starfieldOps.setStarfieldNebulaColor(
          params as StarfieldState,
          parameter,
          color,
        ),
      options,
    );
  const setNebulaParameter = (
    parameter: StarfieldNebulaParameterKey,
    value: number,
    options?: HistoryOptions,
  ) =>
    updateSelectedLayerParams(
      (params) =>
        starfieldOps.setStarfieldNebulaParameter(
          params as StarfieldState,
          parameter,
          value,
        ),
      options,
    );
  const setQuality = (quality: StarfieldQuality) =>
    updateSelectedLayerParams((params) =>
      starfieldOps.setStarfieldQuality(params as StarfieldState, quality),
    );
  const setStarsParameter = (
    parameter: StarfieldStarsParameterKey,
    value: number,
    options?: HistoryOptions,
  ) =>
    updateSelectedLayerParams(
      (params) =>
        starfieldOps.setStarfieldStarsParameter(
          params as StarfieldState,
          parameter,
          value,
        ),
      options,
    );
  const updateAnchor = (
    id: string,
    update: Partial<Omit<StarfieldFieldAnchor, "id">>,
    options?: HistoryOptions,
  ) =>
    updateSelectedLayerParams(
      (params) =>
        starfieldOps.updateStarfieldFieldAnchor(
          params as StarfieldState,
          id,
          update,
        ),
      options,
    );

  return (
    <Widget title="Starfield" value="starfield">
      {/* The library has no slot for an action beside a field's label, so the hint sits in a row. */}
      <div
        style={{
          alignItems: "center",
          display: "flex",
          gap: "var(--tp-space-1)",
        }}
      >
        <Select
          label="Quality"
          onValueChange={(event) =>
            setQuality(event.detail.value as StarfieldQuality)
          }
          style={{ flex: 1, minWidth: 0 }}
          value={starfield.quality}
          variant="inline"
          copyable={false}
        >
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </Select>
        <HelpHint
          doc={starfieldQualityHelp}
          label="How starfield quality works"
        />
      </div>

      <SectionSeparator />

      <Tabs defaultValue="stars" fullWidth label="Starfield sections">
        <button slot="tab" value="stars">
          Stars
        </button>
        <button slot="tab" value="nebula">
          Nebula
        </button>
        <button slot="tab" value="clipping">
          Clipping
        </button>

        <TabPanel value="stars">
          <Stack gap={2}>
            {STAR_CONTROLS.map((control) => (
              <StarfieldSlider
                key={control.parameter}
                {...control}
                onChange={setStarsParameter}
                value={starfield.stars[control.parameter]}
              />
            ))}
          </Stack>
        </TabPanel>

        <TabPanel value="nebula">
          <Stack gap={2}>
            {NEBULA_COLORS.map((color) => (
              <ColorField
                key={color.parameter}
                label={color.label}
                onChange={(nextColor, options) =>
                  setNebulaColor(color.parameter, nextColor, options)
                }
                value={starfield.nebula[color.parameter]}
              />
            ))}
            {NEBULA_CONTROLS.map((control) => (
              <StarfieldSlider
                key={control.parameter}
                {...control}
                onChange={setNebulaParameter}
                value={starfield.nebula[control.parameter]}
              />
            ))}
            <Field legend="Nebula Field" legendScale="field">
              <div slot="group">
                <FieldGradientGroup
                  label="Nebula field"
                  onAddAnchor={addAnchor}
                  onInteractionEnd={commitHistoryTransaction}
                  onInteractionStart={beginHistoryTransaction}
                  onRandomize={randomizeField}
                  onRemoveAnchor={removeAnchor}
                  onReset={resetField}
                  onSelectAnchor={selectAnchor}
                  onSetAmplitude={setFieldAmplitude}
                  onSetFrequency={setFieldFrequency}
                  onSetMode={setFieldMode}
                  onSetPower={setFieldPower}
                  onUpdateAnchor={updateAnchor}
                  value={starfield.nebulaField}
                />
              </div>
            </Field>
          </Stack>
        </TabPanel>

        <TabPanel value="clipping">
          <Stack gap={2}>
            <Select
              label="Preset"
              onValueChange={(event) => {
                const value = String(event.detail.value);

                if (value === "custom") {
                  return;
                }

                const preset = CLIP_PRESETS.find((entry) => entry.id === value);

                if (preset) {
                  setClip(preset.clip);
                }
              }}
              value={getMatchingClipPresetId(starfield.clip)}
              variant="inline"
              copyable={false}
            >
              {CLIP_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
              <option value="custom">Custom</option>
            </Select>
            {CLIP_CONTROLS.map((control) => (
              <StarfieldSlider
                key={control.parameter}
                {...control}
                onChange={setClipParameter}
                value={starfield.clip[control.parameter]}
              />
            ))}
          </Stack>
        </TabPanel>
      </Tabs>
    </Widget>
  );
}
