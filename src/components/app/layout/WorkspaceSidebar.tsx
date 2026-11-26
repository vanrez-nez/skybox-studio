import type { CSSProperties } from "react";

import { LayersWidget } from "@/components/sidebar/layers/LayersWidget";
import { ScenarioWidget } from "@/components/sidebar/scenario/ScenarioWidget";
import { SceneWidget } from "@/components/sidebar/scenario/SceneWidget";
import { SectionStack } from "@/components/sidebar/section-stack";
import {
  getEffectLayerAddon,
  getEffectLayerAddons,
} from "@/effects/effect-layer";
import { useWorkspaceStore } from "@/store/app";

const SIDEBAR_STYLE: CSSProperties = {
  background: "var(--tp-card)",
  inlineSize: "100%",
  minBlockSize: "100%",
  padding: "var(--tp-space-2)",
};

const FIXED_SECTIONS = ["layers", "scenario", "scene"];

export function WorkspaceSidebar() {
  const activeView = useWorkspaceStore((state) => state.activeView);
  const selectedLayer = useWorkspaceStore((state) =>
    state.effectLayers.find((layer) => layer.id === state.selectedLayerId),
  );

  // Every panel the sidebar can show: the fixed ones plus one per registered layer type (each layer
  // panel's Widget value is its layer type).
  const sections = [
    ...FIXED_SECTIONS,
    ...getEffectLayerAddons().map((addon) => addon.type),
  ];
  const SelectedPanel = selectedLayer
    ? getEffectLayerAddon(selectedLayer.type).Panel
    : undefined;

  return (
    <aside aria-label="Workspace sidebar" style={SIDEBAR_STYLE}>
      <SectionStack values={sections} variant="separated">
        {activeView === "preview" ? (
          <>
            <ScenarioWidget />
            <SceneWidget />
          </>
        ) : (
          <>
            <LayersWidget />
            {SelectedPanel ? <SelectedPanel /> : null}
          </>
        )}
      </SectionStack>
    </aside>
  );
}
