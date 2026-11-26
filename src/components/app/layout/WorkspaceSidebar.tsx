import type { CSSProperties } from "react";
import { ScrollArea } from "@tweakpad/ui/react";

import { LayersWidget } from "@/components/sidebar/layers/LayersWidget";
import { ScenarioWidget } from "@/components/sidebar/scenario/ScenarioWidget";
import { SceneWidget } from "@/components/sidebar/scenario/SceneWidget";
import { SectionStack } from "@/components/sidebar/section-stack";
import {
  getEffectLayerAddon,
  getEffectLayerAddons,
} from "@/effects/effect-layer";
import { useWorkspaceStore } from "@/store/app";

// No surface of its own: the sidebar is a column of panels (each a separated accordion surface,
// spaced by the accordion's own space-2 gap), lining up with the viewport pane beside it. It scrolls
// in a library scroll area filling its workspace panel, and pads inside it (the half-gap the other
// panel pads on its host), so the slim scrollbar runs in the gutter beside the panels. Its edge fade
// marks whichever end still has panels scrolled out of view.
const SCROLL_STYLE: CSSProperties = { blockSize: "100%", inlineSize: "100%" };
const SIDEBAR_STYLE: CSSProperties = { padding: "var(--tp-space-1)" };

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
    <ScrollArea scrollEdgeFade style={SCROLL_STYLE}>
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
    </ScrollArea>
  );
}
