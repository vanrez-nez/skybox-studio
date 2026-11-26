import { Section, SectionStack } from "@/components/sidebar/section-stack";
import {
  resolveTerrainParams,
  type TerrainParams,
} from "@/scenarios/terrain/params";
import { TERRAIN_SCENARIO_ID } from "@/scenarios/terrain";
import { useWorkspaceStore } from "@/store/app";
import { SliderField } from "@/components/sidebar/fields";

const units: Intl.NumberFormatOptions = { maximumFractionDigits: 0 };

const TERRAIN_SECTIONS = ["terrain", "erosion"];

export function TerrainPanel() {
  const stored = useWorkspaceStore(
    (state) => state.scenarioParams[TERRAIN_SCENARIO_ID],
  ) as Partial<TerrainParams> | undefined;
  const params = resolveTerrainParams(stored);
  const updateScenarioParams = useWorkspaceStore(
    (state) => state.updateScenarioParams,
  );
  const set = (patch: Partial<TerrainParams>) =>
    updateScenarioParams(TERRAIN_SCENARIO_ID, patch as Record<string, unknown>);

  return (
    <SectionStack values={TERRAIN_SECTIONS}>
      <Section title="Terrain" value="terrain">
        <SliderField
          format={units}
          label="Seed"
          max={9999}
          min={0}
          onValueChange={(seed) => set({ seed })}
          step={1}
          value={params.seed}
        />
        <SliderField
          format={units}
          label="Extent"
          max={3000}
          min={400}
          onValueChange={(extent) => set({ extent })}
          step={50}
          value={params.extent}
        />
        <SliderField
          format={units}
          label="Height"
          max={3000}
          min={0}
          onValueChange={(reliefHeight) => set({ reliefHeight })}
          step={25}
          value={params.reliefHeight}
        />
        <SliderField
          label="Sea level"
          max={1}
          min={0}
          onValueChange={(seaLevel) => set({ seaLevel })}
          step={0.01}
          value={params.seaLevel}
        />
        <SliderField
          label="Frequency"
          max={8}
          min={0.5}
          onValueChange={(frequency) => set({ frequency })}
          step={0.1}
          value={params.frequency}
        />
        <SliderField
          format={units}
          label="Octaves"
          max={8}
          min={1}
          onValueChange={(octaves) => set({ octaves })}
          step={1}
          value={params.octaves}
        />
        <SliderField
          label="Detail falloff"
          max={0.9}
          min={0.05}
          onValueChange={(gain) => set({ gain })}
          step={0.01}
          value={params.gain}
        />
        <SliderField
          label="Roughness"
          max={1}
          min={0}
          onValueChange={(roughness) => set({ roughness })}
          step={0.01}
          value={params.roughness}
        />
      </Section>

      <Section title="Erosion" value="erosion">
        <SliderField
          label="Scale"
          max={0.3}
          min={0.05}
          onValueChange={(erosionScale) => set({ erosionScale })}
          step={0.01}
          value={params.erosionScale}
        />
        <SliderField
          label="Strength"
          max={0.4}
          min={0}
          onValueChange={(erosionStrength) => set({ erosionStrength })}
          step={0.01}
          value={params.erosionStrength}
        />
        <SliderField
          label="Gullies"
          max={1}
          min={0}
          onValueChange={(gullyWeight) => set({ gullyWeight })}
          step={0.01}
          value={params.gullyWeight}
        />
        <SliderField
          label="Detail"
          max={3}
          min={0.5}
          onValueChange={(erosionDetail) => set({ erosionDetail })}
          step={0.05}
          value={params.erosionDetail}
        />
        <SliderField
          format={units}
          label="Octaves"
          max={7}
          min={1}
          onValueChange={(erosionOctaves) => set({ erosionOctaves })}
          step={1}
          value={params.erosionOctaves}
        />
        <SliderField
          label="Ridge rounding"
          max={1}
          min={0}
          onValueChange={(ridgeRounding) => set({ ridgeRounding })}
          step={0.01}
          value={params.ridgeRounding}
        />
        <SliderField
          label="Crease rounding"
          max={1}
          min={0}
          onValueChange={(creaseRounding) => set({ creaseRounding })}
          step={0.01}
          value={params.creaseRounding}
        />
      </Section>
    </SectionStack>
  );
}
