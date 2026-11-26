import { Eye, PencilRuler, type LucideIcon } from "lucide-react";
import { Toggle, ToggleGroup } from "@tweakpad/ui/react";

import { useWorkspaceStore } from "@/store/app";
import { workspaceViews, type WorkspaceView } from "@/store/modules/scene";

const viewIcons: Record<WorkspaceView, LucideIcon> = {
  editor: PencilRuler,
  preview: Eye,
};

export function ViewTabs() {
  const activeView = useWorkspaceStore((state) => state.activeView);
  const setActiveView = useWorkspaceStore((state) => state.setActiveView);

  return (
    <ToggleGroup
      label="Workspace views"
      onValueChange={(event) => {
        // One view is always active: re-pressing it proposes an empty selection, never accepted.
        const [view] = event.detail.value;

        if (view) {
          setActiveView(view as WorkspaceView);
        }
      }}
      size="sm"
      spacing={0}
      value={[activeView]}
      variant="outline"
    >
      {workspaceViews.map((view) => {
        const Icon = viewIcons[view.id];

        return (
          <Toggle key={view.id} value={view.id}>
            <Icon aria-hidden size="1em" />
            {view.label}
          </Toggle>
        );
      })}
    </ToggleGroup>
  );
}
