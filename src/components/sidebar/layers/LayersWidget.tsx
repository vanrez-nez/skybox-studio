import {
  type ComponentType,
  type CSSProperties,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import {
  Blend as BlendIcon,
  CircleDot,
  Ellipsis,
  Focus,
  Lock,
  LockOpen,
  Trash2,
  type LucideProps,
} from "lucide-react";
import { type TpSelect } from "@tweakpad/ui";
import {
  type LayersChange,
  type Layer as LayerRecord,
  type TpLayers,
} from "@tweakpad/ui/widgets";
import { eyeIcon } from "@tweakpad/ui/icons/eye";
import { eyeOffIcon } from "@tweakpad/ui/icons/eye-off";
import { lockIcon } from "@tweakpad/ui/icons/lock";
import {
  Button,
  EmptyState,
  InputGroup,
  Menu,
  MenuItem,
  Select,
  Separator,
  Toggle,
} from "@tweakpad/ui/react";
import { Layers } from "@tweakpad/ui/widgets/react";

import { NumberField } from "@/components/sidebar/fields";
import { Widget } from "../panels/Widget";
import { BLEND_MODE_GROUPS } from "@/effects/blend-modes";
import {
  getEffectLayerAddon,
  getEffectLayerAddons,
  getEffectLayerFocusTarget,
  type EffectLayer,
  type EffectLayerBlendMode,
} from "@/effects/effect-layer";
import { useWorkspaceStore } from "@/store/app";

// Blend and opacity share the header bar 3:2, so the longest mode name ("Color Dodge") shows in
// full and the percentage stays compact.
const BLEND_SHARE: CSSProperties = { flex: "3 1 0" };
const OPACITY_SHARE: CSSProperties = { flex: "2 1 0" };

// Layer rows are rendered by the Layers widget (Lit templates), which cannot render React
// components, so each lucide icon component is rendered once into a detached SVG and cloned for
// every row.
const iconCache = new Map<ComponentType<LucideProps>, SVGElement>();

function iconElement(Icon: ComponentType<LucideProps>) {
  let svg = iconCache.get(Icon);

  if (!svg) {
    const host = document.createElement("div");
    const root = createRoot(host);

    flushSync(() => root.render(<Icon aria-hidden size="1em" />));
    svg = host.querySelector("svg") ?? undefined;
    root.unmount();

    if (!svg) {
      return null;
    }

    iconCache.set(Icon, svg);
  }

  return svg.cloneNode(true) as SVGElement;
}

function getLayerIcon(layer: EffectLayer) {
  return getEffectLayerAddon(layer.type).Icon ?? CircleDot;
}

/**
 * One record per effect layer. Visibility maps onto the layer's `enabled` flag (a hidden layer
 * stays selectable and editable, so it is not the widget's freezing `enabled` state); the lock
 * shows only while locked, and a press on it unlocks the layer.
 */
function toLayerRecord(layer: EffectLayer): LayerRecord<EffectLayer> {
  return {
    data: layer,
    id: layer.id,
    label: layer.name,
    states: [
      {
        label: "Lock",
        name: "locked",
        value: layer.locked ? "locked" : "unlocked",
        values: [
          { icon: lockIcon, label: "Locked", value: "locked" },
          { label: "Unlocked", value: "unlocked" },
        ],
      },
      {
        label: "Visibility",
        name: "visibility",
        value: layer.enabled ? "visible" : "hidden",
        values: [
          { icon: eyeIcon, label: "Visible", value: "visible" },
          { dims: true, icon: eyeOffIcon, label: "Hidden", value: "hidden" },
        ],
      },
    ],
  };
}

/** The layer id of the row an event happened in, read across the widget's shadow roots. */
function layerIdFromEvent(event: Event): string | null {
  for (const node of event.composedPath()) {
    if (node instanceof HTMLElement && node.localName === "tp-tree-item") {
      const state = (node as HTMLElement & { state?: { id: string } | null })
        .state;

      return state?.id ?? null;
    }
  }

  return null;
}

export function LayersWidget() {
  const layersId = useId();
  const layersRef = useRef<TpLayers | null>(null);
  const blendSelectRef = useRef<TpSelect | null>(null);
  const [contextLayerId, setContextLayerId] = useState<string | null>(null);
  const addEffectLayer = useWorkspaceStore((state) => state.addEffectLayer);
  const beginHistoryTransaction = useWorkspaceStore(
    (state) => state.beginHistoryTransaction,
  );
  const clearPreviewEffectLayerBlendMode = useWorkspaceStore(
    (state) => state.clearPreviewEffectLayerBlendMode,
  );
  const commitHistoryTransaction = useWorkspaceStore(
    (state) => state.commitHistoryTransaction,
  );
  const deleteEffectLayer = useWorkspaceStore(
    (state) => state.deleteEffectLayer,
  );
  const deleteSelectedEffectLayer = useWorkspaceStore(
    (state) => state.deleteSelectedEffectLayer,
  );
  const emitLayerFocusRequest = useWorkspaceStore(
    (state) => state.emitLayerFocusRequest,
  );
  const effectLayers = useWorkspaceStore((state) => state.effectLayers);
  const reorderEffectLayer = useWorkspaceStore(
    (state) => state.reorderEffectLayer,
  );
  const renameEffectLayer = useWorkspaceStore(
    (state) => state.renameEffectLayer,
  );
  const selectEffectLayer = useWorkspaceStore(
    (state) => state.selectEffectLayer,
  );
  const selectedLayerId = useWorkspaceStore((state) => state.selectedLayerId);
  const setEffectLayerBlendMode = useWorkspaceStore(
    (state) => state.setEffectLayerBlendMode,
  );
  const setEffectLayerOpacity = useWorkspaceStore(
    (state) => state.setEffectLayerOpacity,
  );
  const setPreviewEffectLayerBlendMode = useWorkspaceStore(
    (state) => state.setPreviewEffectLayerBlendMode,
  );
  const setEffectLayerLocked = useWorkspaceStore(
    (state) => state.setEffectLayerLocked,
  );
  const toggleEffectLayerEnabled = useWorkspaceStore(
    (state) => state.toggleEffectLayerEnabled,
  );
  const canDeleteLayer = effectLayers.length > 0 && Boolean(selectedLayerId);
  const selectedLayer = effectLayers.find(
    (layer) => layer.id === selectedLayerId,
  );
  const selectedLayerFocusTarget = getEffectLayerFocusTarget(selectedLayer);
  const contextLayer = effectLayers.find(
    (layer) => layer.id === contextLayerId,
  );
  const records = useMemo(() => effectLayers.map(toLayerRecord), [effectLayers]);
  const selection = useMemo(
    () => (selectedLayerId ? [selectedLayerId] : []),
    [selectedLayerId],
  );

  // The row context menu targets the whole stack; remember which row it was opened on.
  useEffect(() => {
    const layers = layersRef.current;

    if (!layers) {
      return;
    }

    const rememberRow = (event: Event) =>
      setContextLayerId(layerIdFromEvent(event));

    layers.addEventListener("contextmenu", rememberRow, true);

    return () => layers.removeEventListener("contextmenu", rememberRow, true);
  }, []);

  useEffect(() => {
    clearPreviewEffectLayerBlendMode();
  }, [clearPreviewEffectLayerBlendMode, selectedLayerId]);

  const previewBlendMode = (blendMode: EffectLayerBlendMode) => {
    if (!selectedLayer?.id) {
      clearPreviewEffectLayerBlendMode();
      return;
    }

    setPreviewEffectLayerBlendMode(selectedLayer.id, blendMode);
  };

  // The stack is controlled: each accepted proposal goes through the store, which publishes the
  // new records back. Anything the store has no action for is refused.
  const applyLayersChange = (
    change: LayersChange,
    proposed: readonly LayerRecord[],
  ) => {
    switch (change.action) {
      case "move": {
        // A flat list: the moved layer lands after its new predecessor, or before its new
        // successor when it becomes the first row.
        const [layerId] = change.ids;
        const order = proposed.map((record) => record.id);
        const index = layerId ? order.indexOf(layerId) : -1;

        if (!layerId || index === -1) {
          return false;
        }

        if (index > 0) {
          reorderEffectLayer(layerId, order[index - 1], "bottom");
        } else if (order.length > 1) {
          reorderEffectLayer(layerId, order[1], "top");
        }

        return true;
      }
      case "rename":
        renameEffectLayer(change.id, change.label);
        return true;
      case "state":
        for (const id of change.ids) {
          const layer = effectLayers.find((candidate) => candidate.id === id);

          if (!layer) {
            continue;
          }

          if (change.name === "locked") {
            setEffectLayerLocked(id, change.value === "locked");
          } else if (
            change.name === "visibility" &&
            layer.enabled !== (change.value === "visible")
          ) {
            toggleEffectLayerEnabled(id);
          }
        }

        return true;
      default:
        return false;
    }
  };

  return (
    <Widget title="Layers" value="layers">
      <Layers
        canRename
        canRemove={false}
        id={layersId}
        label="Effect layers"
        layers={records}
        active={selectedLayerId}
        value={selection}
        size="sm"
        ref={layersRef}
        renderLayer={(layer) =>
          iconElement(getLayerIcon((layer as LayerRecord<EffectLayer>).data!))
        }
        onTpActiveChange={(event) => {
          if (event.target !== event.currentTarget) {
            return;
          }

          if (event.detail.value) {
            selectEffectLayer(event.detail.value);
          }
        }}
        onTpLayersChange={(event) => {
          // Controls in the header and footer bubble their own value events through the stack.
          if (event.target !== event.currentTarget) {
            return;
          }

          const change = event.detail.metadata?.change as LayersChange | undefined;

          if (!change || !applyLayersChange(change, event.detail.value)) {
            event.preventDefault();
          }
        }}
      >
        <BlendIcon aria-hidden size="1em" slot="header" />
        <Select
          aria-label="Blend mode"
          style={BLEND_SHARE}
          disabled={!selectedLayer}
          // Keyboard highlighting reports through onItemHighlighted; a non-searchable Select does
          // not report pointer highlighting, so hover reads the highlighted option on each move.
          onPointerLeave={() => {
            if (blendSelectRef.current?.open) {
              clearPreviewEffectLayerBlendMode();
            }
          }}
          onPointerMove={() => {
            const select = blendSelectRef.current;
            const value = select?.open ? select.highlightedValue : undefined;

            if (typeof value === "string") {
              previewBlendMode(value as EffectLayerBlendMode);
            }
          }}
          onItemHighlighted={(value) => {
            if (typeof value === "string") {
              previewBlendMode(value as EffectLayerBlendMode);
            } else {
              clearPreviewEffectLayerBlendMode();
            }
          }}
          onOpenChange={(event) => {
            if (!event.detail.value) {
              clearPreviewEffectLayerBlendMode();
            }
          }}
          onValueChange={(event) => {
            clearPreviewEffectLayerBlendMode();

            if (selectedLayer?.id) {
              setEffectLayerBlendMode(
                selectedLayer.id,
                event.detail.value as EffectLayerBlendMode,
              );
            }
          }}
          ref={blendSelectRef}
          slot="header"
          value={selectedLayer?.blendMode ?? "normal"}
        >
          {BLEND_MODE_GROUPS.map((group, groupIndex) => [
            groupIndex > 0 ? <hr key={`${group.label}-separator`} /> : null,
            ...group.modes.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            )),
          ])}
        </Select>
        <InputGroup slot="header" style={OPACITY_SHARE}>
          <NumberField
            ariaLabel="Opacity"
            disabled={!selectedLayer}
            max={100}
            min={0}
            onInteractionEnd={commitHistoryTransaction}
            onInteractionStart={beginHistoryTransaction}
            onValueChange={(value) =>
              selectedLayer?.id &&
              setEffectLayerOpacity(selectedLayer.id, value)
            }
            step={1}
            value={selectedLayer?.opacity ?? 100}
            variant="default"
          />
          <span slot="inline-end">%</span>
        </InputGroup>

        <EmptyState slot="empty" title="Empty layers" />

        <Menu align="start" label="Add layer" slot="footer">
          <Button size="icon-sm" slot="trigger" variant="ghost">
            <Ellipsis aria-hidden slot="icon-start" />
            Add layer
          </Button>
          {getEffectLayerAddons().map((addon) => {
            const AddonIcon = addon.Icon ?? CircleDot;

            return (
              <MenuItem
                key={addon.type}
                onClick={() =>
                  addEffectLayer(
                    addon.type,
                    addon.type === "spot" ||
                      addon.type === "moon" ||
                      addon.type === "sun"
                      ? {
                          centerDirection:
                            useWorkspaceStore.getState().sceneLookDirection,
                        }
                      : undefined,
                  )
                }
              >
                <AddonIcon aria-hidden size="1em" />
                {addon.displayName}
              </MenuItem>
            );
          })}
        </Menu>
        <Button
          disabled={!selectedLayer || !selectedLayerFocusTarget}
          onClick={() => {
            if (selectedLayer?.id && selectedLayerFocusTarget) {
              emitLayerFocusRequest(selectedLayer.id);
            }
          }}
          size="icon-sm"
          slot="footer"
          variant="ghost"
        >
          <Focus aria-hidden slot="icon-start" />
          Focus selected layer
        </Button>
        <Toggle
          aria-label={
            selectedLayer?.locked
              ? "Unlock selected layer"
              : "Lock selected layer"
          }
          disabled={!selectedLayer}
          onPressedChange={(event) => {
            if (selectedLayer) {
              setEffectLayerLocked(
                selectedLayer.id,
                event.detail.value === true,
              );
            }
          }}
          pressed={Boolean(selectedLayer?.locked)}
          size="icon-sm"
          slot="header-end"
        >
          {selectedLayer?.locked ? (
            <Lock aria-hidden size="1em" />
          ) : (
            <LockOpen aria-hidden size="1em" />
          )}
        </Toggle>
        <Button
          disabled={!canDeleteLayer}
          onClick={deleteSelectedEffectLayer}
          size="icon-sm"
          slot="footer-end"
          variant="ghost"
        >
          <Trash2 aria-hidden slot="icon-start" />
          Delete selected layer
        </Button>
      </Layers>
      <Menu for={layersId} invocation="context" label="Layer actions">
        <MenuItem
          disabled={!contextLayer}
          onClick={() => {
            if (contextLayer) {
              selectEffectLayer(contextLayer.id);
              // After the menu returns focus to the stack, so the rename field keeps it.
              window.setTimeout(
                () => void layersRef.current?.renameLayer(contextLayer.id),
                0,
              );
            }
          }}
        >
          Rename
        </MenuItem>
        <MenuItem
          disabled={!contextLayer}
          onClick={() =>
            contextLayer && toggleEffectLayerEnabled(contextLayer.id)
          }
        >
          {contextLayer?.enabled === false ? "Enable" : "Disable"}
        </MenuItem>
        <MenuItem
          disabled={!contextLayer}
          onClick={() =>
            contextLayer &&
            setEffectLayerLocked(contextLayer.id, !contextLayer.locked)
          }
        >
          {contextLayer?.locked ? "Unlock" : "Lock"}
        </MenuItem>
        <Separator />
        <MenuItem
          disabled={!contextLayer || !canDeleteLayer}
          onClick={() => contextLayer && deleteEffectLayer(contextLayer.id)}
          variant="destructive"
        >
          Delete
        </MenuItem>
      </Menu>
    </Widget>
  );
}
