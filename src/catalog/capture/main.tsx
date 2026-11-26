import "@/styles.css";

import { type CSSProperties, useEffect, useState } from "react";
import ReactDOM from "react-dom/client";

// Not "@/catalog/catalog": it imports the preview images, so writing one would hot-reload this page.
import {
  CATALOG_PREVIEW_SIZE,
  capturePreview,
  isPreviewSettled,
} from "@/catalog/preview-capture";
import { ThreeWorkspaceScene } from "@/components/scene/ThreeWorkspaceScene";
import {
  isSkyboxDocument,
  migrateSkyboxDocument,
  readSkyboxDocumentLayers,
} from "@/effects/skybox-document";
import { createDefaultSceneParams } from "@/scenarios/scene-params";
import { TERRAIN_SCENARIO_ID } from "@/scenarios/terrain";
import { createDefaultTerrainParams } from "@/scenarios/terrain/params";
import { useWorkspaceStore } from "@/store/app";

// Development page behind `npm run catalog:previews` (served only by the dev server, see
// scripts/vite-catalog-capture.ts). It loads each preset into a Preview scene with the default
// terrain and scene settings, waits until the terrain and sky lighting are built, and writes a still
// with the catalog framing as the preset's preview.webp.
//
// It runs in its own tab and never touches the document library. The workspace store persists to
// this tab's sessionStorage only, so an editing session in another tab is unaffected.

const API = "/__catalog";
/** Longest wait for one preset's scene to build. */
const SETTLE_TIMEOUT_MS = 90_000;
/** Consecutive settled checks (one per frame) before capturing, so a just-queued rebake is seen. */
const SETTLED_FRAMES = 10;

const PAGE_STYLE: CSSProperties = {
  background: "var(--tp-background)",
  color: "var(--tp-foreground)",
  display: "grid",
  font: "var(--tp-text-sm) / 1.5 var(--tp-font-sans, system-ui)",
  gap: "var(--tp-space-3)",
  justifyItems: "start",
  minBlockSize: "100vh",
  padding: "var(--tp-space-4)",
};
// Half the still's size: the still is rendered off-screen at full size, this only shows progress.
const SCENE_STYLE: CSSProperties = {
  blockSize: CATALOG_PREVIEW_SIZE.height / 2,
  inlineSize: CATALOG_PREVIEW_SIZE.width / 2,
  position: "relative",
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API}${path}`, init);
  const body = (await response.json()) as T & { error?: string };

  if (!response.ok) {
    throw new Error(body.error ?? `${init?.method ?? "GET"} ${path} failed (${response.status}).`);
  }

  return body;
}

const postEvent = (run: string, event: Record<string, unknown>) =>
  api(`/runs/${run}/events`, {
    body: JSON.stringify(event),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function waitUntilSettled(): Promise<void> {
  const deadline = performance.now() + SETTLE_TIMEOUT_MS;
  let settledFrames = 0;

  while (settledFrames < SETTLED_FRAMES) {
    if (performance.now() > deadline) {
      throw new Error("The scene did not finish building in time.");
    }

    await nextFrame();
    settledFrames = isPreviewSettled() ? settledFrames + 1 : 0;
  }
}

async function capturePreset(id: string): Promise<void> {
  const document = await api<unknown>(`/presets/${id}/document`);

  if (!isSkyboxDocument(document)) {
    throw new Error("Its document is not a valid Skybox Studio document.");
  }

  const migrated = migrateSkyboxDocument(document);

  useWorkspaceStore.setState({
    effectLayers: readSkyboxDocumentLayers(migrated),
    previewEffectLayerBlendMode: null,
    selectedLayerId: "",
    skyGeometryType: migrated.geometry,
  });
  await waitUntilSettled();

  const still = await capturePreview(CATALOG_PREVIEW_SIZE.width, CATALOG_PREVIEW_SIZE.height);

  await api(`/presets/${id}/preview`, {
    body: still,
    headers: { "Content-Type": "image/webp" },
    method: "PUT",
  });
}

async function runCapture(run: string, report: (line: string) => void): Promise<void> {
  const { presets } = await api<{ presets: string[] }>(`/runs/${run}`);

  await postEvent(run, { type: "start" });

  for (const [index, id] of presets.entries()) {
    report(`Capturing ${id} (${index + 1} of ${presets.length})…`);

    try {
      await capturePreset(id);
      await postEvent(run, { id, ok: true, type: "result" });
    } catch (error) {
      await postEvent(run, {
        error: error instanceof Error ? error.message : String(error),
        id,
        ok: false,
        type: "result",
      });
    }
  }

  await postEvent(run, { type: "finish" });
  report(`Done: ${presets.length} preview${presets.length === 1 ? "" : "s"}. You can close this tab.`);
}

function CapturePage({ run }: { run: string | null }) {
  const [status, setStatus] = useState(run ? "Building the scene…" : "Start a run with npm run catalog:previews.");

  useEffect(() => {
    if (!run) {
      return;
    }

    runCapture(run, setStatus).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);

      setStatus(`Failed: ${message}`);
      void postEvent(run, { error: message, type: "finish" }).catch(() => undefined);
    });
  }, [run]);

  return (
    <main style={PAGE_STYLE}>
      <div style={SCENE_STYLE}>
        <ThreeWorkspaceScene mode="preview" />
      </div>
      <p aria-live="polite">{status}</p>
    </main>
  );
}

// Every preset is shot against the same Preview: default terrain and scene, no editor state.
useWorkspaceStore.setState({
  activeScenarioId: TERRAIN_SCENARIO_ID,
  activeView: "preview",
  effectLayers: [],
  scenarioParams: { [TERRAIN_SCENARIO_ID]: createDefaultTerrainParams() },
  sceneParams: createDefaultSceneParams(),
  showOrientationGizmo: false,
});

const root = document.getElementById("root");

if (!root) {
  throw new Error("Missing #root element");
}

// No StrictMode: its double-mounted effects would build the WebGPU scene twice.
ReactDOM.createRoot(root).render(
  <CapturePage run={new URLSearchParams(location.search).get("run")} />
);
