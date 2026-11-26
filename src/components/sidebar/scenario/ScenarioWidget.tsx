import { Widget } from "@/components/sidebar/panels/Widget";
import { Select } from "@tweakpad/ui/react";
import { findScenarioAddon, getScenarioAddons } from "@/scenarios/scenario";
import { useWorkspaceStore } from "@/store/app";

// Scenario picker + the active scenario's own params panel.
export function ScenarioWidget() {
  const activeScenarioId = useWorkspaceStore((state) => state.activeScenarioId);
  const setActiveScenario = useWorkspaceStore(
    (state) => state.setActiveScenario,
  );
  const addons = getScenarioAddons();
  const ActivePanel = findScenarioAddon(activeScenarioId)?.Panel;

  return (
    <Widget title="Scenario" value="scenario">
      <Select
        label="Preset"
        onValueChange={(event) => setActiveScenario(String(event.detail.value))}
        value={activeScenarioId}
        variant="inline"
        copyable={false}
      >
        {addons.map((addon) => (
          <option key={addon.id} value={addon.id}>
            {addon.displayName}
          </option>
        ))}
      </Select>
      {ActivePanel ? <ActivePanel /> : null}
    </Widget>
  );
}
