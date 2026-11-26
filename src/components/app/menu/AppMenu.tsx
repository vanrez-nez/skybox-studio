import {
  type CSSProperties,
  Fragment,
  useEffect,
  useRef,
  useState,
} from "react";
import { HotkeyManager } from "@tanstack/hotkeys";
import type { RegisterableHotkey } from "@tanstack/hotkeys";

import {
  Button,
  Kbd,
  KbdGroup,
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  Menubar,
  Separator,
} from "@tweakpad/ui/react";
import { useWorkspaceStore } from "@/store/app";
import {
  type CameraRotationMode,
  type MenuCommandId,
  type MenuId,
  type SceneRenderMode,
  type SkyGeometryType,
} from "@/store/modules/scene";
import { getEffectLayerFocusTarget } from "@/effects/effect-layer";
import { getEffectLayerInterface } from "@/effects/effect-layer-interfaces";
import { isSkyboxDocument } from "@/effects/skybox-document";
import { exportCatalogPreset } from "@/catalog/authoring";
import {
  duplicateActiveDocument,
  importDocumentFromFile,
  newDocument,
} from "@/store/document-actions";

type AppMenuItem = {
  disabled?: boolean;
  id: MenuCommandId;
  label: string;
  separatorBefore?: boolean;
  shortcut?: string[];
};

const fileExportItems: AppMenuItem[] = [
  // "Document" is the project bundle (manifest.json + image assets) — the dialog this menu
  // previously exposed as "Runtime".
  { id: "file.export.runtime", label: "Document" },
  { id: "file.export.image", label: "Image" },
];
const LAYER_TRANSFORM_KEYBOARD_SCOPE = "layer-transform-keyboard";
const LAYER_TRANSFORM_KEYBOARD_COMMIT_DELAY_MS = 300;
const LAYER_POSITION_DIRECTIONS = [
  { delta: { x: -1, y: 0 }, key: "ArrowLeft" },
  { delta: { x: 1, y: 0 }, key: "ArrowRight" },
  { delta: { x: 0, y: 1 }, key: "ArrowUp" },
  { delta: { x: 0, y: -1 }, key: "ArrowDown" },
] as const;
const LAYER_POSITION_MODIFIERS = [
  {},
  { shift: true },
  { alt: true },
  { alt: true, shift: true },
] as const;
const LAYER_POSITION_HOTKEYS = LAYER_POSITION_MODIFIERS.flatMap((modifier) =>
  LAYER_POSITION_DIRECTIONS.map((direction) => ({
    delta: direction.delta,
    hotkey: { key: direction.key, ...modifier } satisfies RegisterableHotkey,
  })),
);

const menuItems: Array<{
  id: MenuId;
  label: string;
}> = [
  {
    id: "file",
    label: "File",
  },
  { id: "edit", label: "Edit" },
  { id: "layer", label: "Layer" },
  { id: "view", label: "View" },
  { id: "sky", label: "Sky" },
];

function isMacPlatform() {
  if (typeof navigator === "undefined") {
    return false;
  }

  return /Mac|iPhone|iPad/.test(navigator.platform);
}

function getDeleteShortcutKey() {
  return isMacPlatform() ? "Backspace" : "Delete";
}

function getLayerPositionNudgeStep(event: KeyboardEvent) {
  if (event.altKey) {
    return 0.1;
  }

  return event.shiftKey ? 10 : 1;
}

// Display-only hint; the hotkeys themselves are registered with @tanstack/hotkeys below.
function Shortcut({ keys }: { keys: string[] }) {
  return (
    <KbdGroup data-menu-shortcut="" separator="none">
      {keys.map((key) => (
        <Kbd key={key} value={key} />
      ))}
    </KbdGroup>
  );
}

const MENU_BAR_STYLE: CSSProperties = {
  alignItems: "center",
  blockSize: "100%",
  display: "flex",
  justifySelf: "start",
  minInlineSize: 0,
};

// The last load's outcome, announced politely beside the menus.
const LOAD_STATUS_STYLE: CSSProperties = {
  color: "var(--tp-muted-foreground)",
  fontSize: "var(--tp-text-xs)",
  minInlineSize: 0,
  overflow: "hidden",
  paddingInline: "var(--tp-space-2)",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

export function AppMenu() {
  const emitMenuEvent = useWorkspaceStore((state) => state.emitMenuEvent);
  const undoHistory = useWorkspaceStore((state) => state.undoHistory);
  const redoHistory = useWorkspaceStore((state) => state.redoHistory);
  const canUndo = useWorkspaceStore((state) => state.historyPast.length > 0);
  const canRedo = useWorkspaceStore((state) => state.historyFuture.length > 0);
  const cameraRotationMode = useWorkspaceStore(
    (state) => state.cameraRotationMode,
  );
  const selectedLayerId = useWorkspaceStore((state) => state.selectedLayerId);
  const sceneRenderMode = useWorkspaceStore((state) => state.sceneRenderMode);
  const skyGeometryType = useWorkspaceStore((state) => state.skyGeometryType);
  const showGroundPlaneHelper = useWorkspaceStore(
    (state) => state.showGroundPlaneHelper,
  );
  const showOrientationGizmo = useWorkspaceStore(
    (state) => state.showOrientationGizmo,
  );
  const showSkyGeometry = useWorkspaceStore((state) => state.showSkyGeometry);
  const setSceneRenderMode = useWorkspaceStore(
    (state) => state.setSceneRenderMode,
  );
  const setCameraRotationMode = useWorkspaceStore(
    (state) => state.setCameraRotationMode,
  );
  const setSkyGeometryType = useWorkspaceStore(
    (state) => state.setSkyGeometryType,
  );
  const setShowGroundPlaneHelper = useWorkspaceStore(
    (state) => state.setShowGroundPlaneHelper,
  );
  const setShowOrientationGizmo = useWorkspaceStore(
    (state) => state.setShowOrientationGizmo,
  );
  const setShowSkyGeometry = useWorkspaceStore(
    (state) => state.setShowSkyGeometry,
  );
  const deleteSelectedEffectLayer = useWorkspaceStore(
    (state) => state.deleteSelectedEffectLayer,
  );
  const emitLayerFocusRequest = useWorkspaceStore(
    (state) => state.emitLayerFocusRequest,
  );
  const applyEffectLayerModifier = useWorkspaceStore(
    (state) => state.applyEffectLayerModifier,
  );
  const beginHistoryTransaction = useWorkspaceStore(
    (state) => state.beginHistoryTransaction,
  );
  const commitHistoryTransaction = useWorkspaceStore(
    (state) => state.commitHistoryTransaction,
  );
  const setEffectLayerLocked = useWorkspaceStore(
    (state) => state.setEffectLayerLocked,
  );
  const toggleEffectLayerEnabled = useWorkspaceStore(
    (state) => state.toggleEffectLayerEnabled,
  );
  // Result of the last Load or catalog preset export, announced beside the menu bar.
  const [fileStatus, setFileStatus] = useState<string | null>(null);
  const isPreviewActive = useWorkspaceStore((state) => state.activeView === "preview");
  const loadInputRef = useRef<HTMLInputElement | null>(null);
  const applyEffectLayerModifierRef = useRef(applyEffectLayerModifier);
  const beginHistoryTransactionRef = useRef(beginHistoryTransaction);
  const commitHistoryTransactionRef = useRef(commitHistoryTransaction);
  const undoRef = useRef(undoHistory);
  const redoRef = useRef(redoHistory);
  const deleteSelectedEffectLayerRef = useRef(deleteSelectedEffectLayer);
  const emitLayerFocusRequestRef = useRef(emitLayerFocusRequest);
  const layerTransformKeyboardActiveRef = useRef(false);
  const layerTransformKeyboardTimerRef = useRef<number | null>(null);
  const selectedLayerIdRef = useRef(selectedLayerId);
  const toggleEffectLayerEnabledRef = useRef(toggleEffectLayerEnabled);
  const deleteShortcutKey = getDeleteShortcutKey();
  // The menus only need these facts about the selected layer. Selecting them as booleans keeps a
  // parameter change (e.g. every move of a viewport drag) from re-rendering the whole menu bar:
  // library Menus keep their items mounted while closed, so a re-render reaches every item.
  const hasSelectedLayer = useWorkspaceStore((state) =>
    state.effectLayers.some((layer) => layer.id === state.selectedLayerId),
  );
  const canFocusSelectedLayer = useWorkspaceStore((state) =>
    Boolean(
      getEffectLayerFocusTarget(
        state.effectLayers.find((layer) => layer.id === state.selectedLayerId),
      ),
    ),
  );
  const isSelectedLayerLocked = useWorkspaceStore((state) =>
    Boolean(
      state.effectLayers.find((layer) => layer.id === state.selectedLayerId)
        ?.locked,
    ),
  );
  const editMenuItems: AppMenuItem[] = [
    {
      disabled: !canUndo,
      id: "edit.undo",
      label: "Undo",
      shortcut: ["mod", "Z"],
    },
    {
      disabled: !canRedo,
      id: "edit.redo",
      label: "Redo",
      shortcut: ["mod", "shift", "Z"],
    },
  ];
  const layerMenuItems: AppMenuItem[] = [
    {
      disabled: !canFocusSelectedLayer,
      id: "layer.focus",
      label: "Focus",
      shortcut: ["mod", "F"],
    },
    {
      disabled: !hasSelectedLayer,
      id: "layer.toggle-visibility",
      label: "Toggle Visibility",
      shortcut: ["mod", "H"],
    },
    {
      disabled: !hasSelectedLayer,
      id: "layer.delete",
      label: "Delete",
      shortcut: [deleteShortcutKey],
    },
    {
      disabled: !hasSelectedLayer || isSelectedLayerLocked,
      id: "layer.lock",
      label: "Lock",
      separatorBefore: true,
    },
    {
      disabled: !hasSelectedLayer || !isSelectedLayerLocked,
      id: "layer.unlock",
      label: "Unlock",
    },
  ];

  useEffect(() => {
    undoRef.current = undoHistory;
  }, [undoHistory]);

  useEffect(() => {
    redoRef.current = redoHistory;
  }, [redoHistory]);

  useEffect(() => {
    deleteSelectedEffectLayerRef.current = deleteSelectedEffectLayer;
  }, [deleteSelectedEffectLayer]);

  useEffect(() => {
    applyEffectLayerModifierRef.current = applyEffectLayerModifier;
  }, [applyEffectLayerModifier]);

  useEffect(() => {
    beginHistoryTransactionRef.current = beginHistoryTransaction;
  }, [beginHistoryTransaction]);

  useEffect(() => {
    commitHistoryTransactionRef.current = commitHistoryTransaction;
  }, [commitHistoryTransaction]);

  useEffect(() => {
    emitLayerFocusRequestRef.current = emitLayerFocusRequest;
  }, [emitLayerFocusRequest]);

  useEffect(() => {
    selectedLayerIdRef.current = selectedLayerId;
  }, [selectedLayerId]);

  useEffect(() => {
    toggleEffectLayerEnabledRef.current = toggleEffectLayerEnabled;
  }, [toggleEffectLayerEnabled]);

  useEffect(() => {
    const hotkeys = HotkeyManager.getInstance();
    const commitKeyboardTransform = () => {
      if (layerTransformKeyboardTimerRef.current !== null) {
        window.clearTimeout(layerTransformKeyboardTimerRef.current);
        layerTransformKeyboardTimerRef.current = null;
      }

      if (!layerTransformKeyboardActiveRef.current) {
        return;
      }

      layerTransformKeyboardActiveRef.current = false;
      commitHistoryTransactionRef.current(LAYER_TRANSFORM_KEYBOARD_SCOPE);
    };
    const scheduleKeyboardTransformCommit = () => {
      if (layerTransformKeyboardTimerRef.current !== null) {
        window.clearTimeout(layerTransformKeyboardTimerRef.current);
      }

      layerTransformKeyboardTimerRef.current = window.setTimeout(
        commitKeyboardTransform,
        LAYER_TRANSFORM_KEYBOARD_COMMIT_DELAY_MS,
      );
    };
    const nudgeSelectedLayerPosition = (
      event: KeyboardEvent,
      direction: { x: number; y: number },
    ) => {
      const state = useWorkspaceStore.getState();
      const selectedLayer = state.effectLayers.find(
        (effectLayer) => effectLayer.id === state.selectedLayerId,
      );

      if (
        !selectedLayer ||
        selectedLayer.locked ||
        !getEffectLayerInterface(selectedLayer, "2d-position")
      ) {
        return;
      }

      const step = getLayerPositionNudgeStep(event);

      if (!layerTransformKeyboardActiveRef.current) {
        layerTransformKeyboardActiveRef.current = true;
        beginHistoryTransactionRef.current(LAYER_TRANSFORM_KEYBOARD_SCOPE);
      }

      applyEffectLayerModifierRef.current(
        selectedLayer.id,
        {
          delta: {
            x: direction.x * step,
            y: direction.y * step,
          },
          interface: "2d-position",
          operation: "translate",
        },
        { history: "skip" },
      );
      scheduleKeyboardTransformCommit();
    };
    const undoHandle = hotkeys.register(
      "Mod+Z",
      () => {
        undoRef.current();
      },
      {
        ignoreInputs: true,
        meta: { name: "Undo" },
        preventDefault: true,
        stopPropagation: true,
      },
    );
    const redoHandle = hotkeys.register(
      "Mod+Shift+Z",
      () => {
        redoRef.current();
      },
      {
        ignoreInputs: true,
        meta: { name: "Redo" },
        preventDefault: true,
        stopPropagation: true,
      },
    );
    // preventDefault matters here: Mod+N would otherwise open a browser window and Mod+O a file picker.
    const newDocumentHandle = hotkeys.register(
      "Mod+N",
      () => {
        newDocument();
      },
      {
        ignoreInputs: true,
        meta: { name: "New Document" },
        preventDefault: true,
        stopPropagation: true,
      },
    );
    const openDocumentHandle = hotkeys.register(
      "Mod+O",
      () => {
        useWorkspaceStore.getState().emitMenuEvent("file.open");
      },
      {
        ignoreInputs: true,
        meta: { name: "Open Document" },
        preventDefault: true,
        stopPropagation: true,
      },
    );
    const toggleVisibilityHandle = hotkeys.register(
      "Mod+H",
      () => {
        const layerId = selectedLayerIdRef.current;

        if (layerId) {
          toggleEffectLayerEnabledRef.current(layerId);
        }
      },
      {
        ignoreInputs: true,
        meta: { name: "Toggle Layer Visibility" },
        preventDefault: true,
        stopPropagation: true,
      },
    );
    const focusLayerHandle = hotkeys.register(
      "Mod+F",
      () => {
        const state = useWorkspaceStore.getState();
        const layer = state.effectLayers.find(
          (effectLayer) => effectLayer.id === state.selectedLayerId,
        );

        if (layer && getEffectLayerFocusTarget(layer)) {
          emitLayerFocusRequestRef.current(layer.id);
        }
      },
      {
        ignoreInputs: true,
        meta: { name: "Focus Layer" },
        preventDefault: true,
        stopPropagation: true,
      },
    );
    const deleteHandle = hotkeys.register(
      deleteShortcutKey,
      () => {
        if (selectedLayerIdRef.current) {
          deleteSelectedEffectLayerRef.current();
        }
      },
      {
        ignoreInputs: true,
        meta: { name: "Delete Layer" },
        preventDefault: true,
        stopPropagation: true,
      },
    );
    const layerPositionHandles = LAYER_POSITION_HOTKEYS.map((positionHotkey) =>
      hotkeys.register(
        positionHotkey.hotkey,
        (event) => nudgeSelectedLayerPosition(event, positionHotkey.delta),
        {
          ignoreInputs: true,
          meta: { name: "Nudge Layer Position" },
          preventDefault: true,
          stopPropagation: true,
        },
      ),
    );

    return () => {
      undoHandle.unregister();
      redoHandle.unregister();
      newDocumentHandle.unregister();
      openDocumentHandle.unregister();
      toggleVisibilityHandle.unregister();
      focusLayerHandle.unregister();
      deleteHandle.unregister();
      layerPositionHandles.forEach((handle) => handle.unregister());
      commitKeyboardTransform();
    };
  }, [deleteShortcutKey]);

  async function loadFile(file: File) {
    try {
      const parsed = JSON.parse(await file.text()) as unknown;

      if (!isSkyboxDocument(parsed)) {
        throw new Error("Not a Skybox Studio document.");
      }

      importDocumentFromFile(
        parsed,
        file.name.replace(/\.skybox\.json$|\.json$/i, ""),
      );
      setFileStatus(`Loaded ${file.name}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      console.warn("[menu] Load failed:", message);
      setFileStatus(`Load failed: ${message}`);
    }
  }

  async function exportPreset() {
    try {
      await exportCatalogPreset();
      setFileStatus("Exported catalog preset");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      console.warn("[menu] Catalog preset export failed:", message);
      setFileStatus(`Catalog preset export failed: ${message}`);
    }
  }

  function handleMenuCommand(id: MenuCommandId) {
    if (id === "edit.undo") {
      undoHistory();
      return;
    }

    if (id === "edit.redo") {
      redoHistory();
      return;
    }

    if (id === "layer.toggle-visibility") {
      if (selectedLayerId) {
        toggleEffectLayerEnabled(selectedLayerId);
      }
      return;
    }

    if (id === "layer.lock") {
      if (selectedLayerId) {
        setEffectLayerLocked(selectedLayerId, true);
      }
      return;
    }

    if (id === "layer.unlock") {
      if (selectedLayerId) {
        setEffectLayerLocked(selectedLayerId, false);
      }
      return;
    }

    if (id === "layer.focus") {
      if (selectedLayerId && canFocusSelectedLayer) {
        emitLayerFocusRequest(selectedLayerId);
      }
      return;
    }

    if (id === "layer.delete") {
      deleteSelectedEffectLayer();
      return;
    }

    emitMenuEvent(id);
  }

  function renderCommandItems(items: AppMenuItem[]) {
    return items.map((menuItem) => (
      <Fragment key={menuItem.id}>
        {menuItem.separatorBefore ? <Separator /> : null}
        <MenuItem
          disabled={menuItem.disabled}
          onClick={() => handleMenuCommand(menuItem.id)}
        >
          <span>{menuItem.label}</span>
          {menuItem.shortcut ? <Shortcut keys={menuItem.shortcut} /> : null}
        </MenuItem>
      </Fragment>
    ));
  }

  function renderFileMenu() {
    return (
      <>
        <MenuItem onClick={() => newDocument()}>
          <span>New</span>
          <Shortcut keys={["mod", "N"]} />
        </MenuItem>
        <MenuItem onClick={() => duplicateActiveDocument()}>
          <span>Make a Copy</span>
        </MenuItem>
        <Menu portal={false}>
          <Button slot="trigger" variant="ghost">
            Open
          </Button>
          <MenuItem onClick={() => handleMenuCommand("file.open")}>
            <span>Document</span>
            <Shortcut keys={["mod", "O"]} />
          </MenuItem>
          <MenuItem onClick={() => handleMenuCommand("file.open.catalog")}>
            <span>From Catalog</span>
          </MenuItem>
        </Menu>
        <Separator />
        <Menu portal={false}>
          <Button slot="trigger" variant="ghost">
            Export
          </Button>
          {renderCommandItems(fileExportItems)}
          {/* Development only: authoring presets for the bundled catalog (src/catalog). The still
              is taken from Preview, so the item waits for it. */}
          {import.meta.env.DEV ? (
            <MenuItem disabled={!isPreviewActive} onClick={() => void exportPreset()}>
              <span>Catalog Preset</span>
            </MenuItem>
          ) : null}
        </Menu>
        <Separator />
        <MenuItem onClick={() => loadInputRef.current?.click()}>
          <span>Load</span>
        </MenuItem>
      </>
    );
  }

  function renderViewMenu() {
    return (
      <>
        <Menu portal={false}>
          <Button slot="trigger" variant="ghost">
            Helpers
          </Button>
          <MenuCheckboxItem
            checked={showOrientationGizmo}
            onCheckedChange={(event) =>
              setShowOrientationGizmo(event.detail.value)
            }
          >
            Orientation Gizmo
          </MenuCheckboxItem>
          <MenuCheckboxItem
            checked={showSkyGeometry}
            onCheckedChange={(event) => setShowSkyGeometry(event.detail.value)}
          >
            Sky Geometry
          </MenuCheckboxItem>
          <MenuCheckboxItem
            checked={showGroundPlaneHelper}
            onCheckedChange={(event) =>
              setShowGroundPlaneHelper(event.detail.value)
            }
          >
            Ground Plane Helper
          </MenuCheckboxItem>
        </Menu>
        <Separator />
        <Menu portal={false}>
          <Button slot="trigger" variant="ghost">
            Camera Rotation
          </Button>
          <MenuRadioGroup
            label="Camera Rotation"
            onValueChange={(event) =>
              setCameraRotationMode(event.detail.value as CameraRotationMode)
            }
            value={cameraRotationMode}
          >
            <MenuRadioItem value="drag">Drag</MenuRadioItem>
            <MenuRadioItem value="scroll">Scroll</MenuRadioItem>
          </MenuRadioGroup>
        </Menu>
      </>
    );
  }

  function renderSkyMenu() {
    return (
      <>
        <Menu portal={false}>
          <Button slot="trigger" variant="ghost">
            Geometry
          </Button>
          <MenuRadioGroup
            label="Geometry"
            onValueChange={(event) =>
              setSkyGeometryType(event.detail.value as SkyGeometryType)
            }
            value={skyGeometryType}
          >
            <MenuRadioItem value="box">Box</MenuRadioItem>
            <MenuRadioItem value="sphere">Sphere</MenuRadioItem>
          </MenuRadioGroup>
        </Menu>
        <Separator />
        <Menu portal={false}>
          <Button slot="trigger" variant="ghost">
            Mode
          </Button>
          <MenuRadioGroup
            label="Mode"
            onValueChange={(event) =>
              setSceneRenderMode(event.detail.value as SceneRenderMode)
            }
            value={
              sceneRenderMode === "texture-baked" ? "live" : sceneRenderMode
            }
          >
            <MenuRadioItem value="live">Live</MenuRadioItem>
            <MenuRadioItem disabled value="texture-baked">
              Texture Baked
            </MenuRadioItem>
          </MenuRadioGroup>
        </Menu>
      </>
    );
  }

  function renderMenuContent(id: MenuId) {
    switch (id) {
      case "file":
        return renderFileMenu();
      case "edit":
        return renderCommandItems(editMenuItems);
      case "layer":
        return renderCommandItems(layerMenuItems);
      case "view":
        return renderViewMenu();
      case "sky":
        return renderSkyMenu();
    }
  }

  return (
    <div style={MENU_BAR_STYLE}>
      {/* Non-modal: an open menu leaves the rest of the page interactive. Activating an item closes it. */}
      <Menubar aria-label="Application menu" modal={false}>
        {menuItems.map((item) => (
          <Menu
            align="start"
            key={item.id}
            onOpenChange={(event) => {
              if (event.detail.value) {
                emitMenuEvent(item.id);
              }
            }}
            portal={false}
            value={item.id}
          >
            <Button size="sm" slot="trigger" variant="ghost">
              {item.label}
            </Button>
            {renderMenuContent(item.id)}
          </Menu>
        ))}
      </Menubar>

      <input
        ref={loadInputRef}
        accept="application/json,.json"
        hidden
        type="file"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];

          event.currentTarget.value = "";

          if (file) {
            void loadFile(file);
          }
        }}
      />
      <div aria-live="polite" style={LOAD_STATUS_STYLE}>
        {fileStatus}
      </div>
    </div>
  );
}
