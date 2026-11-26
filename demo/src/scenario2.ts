// Scenario 2: the runtime's two render modes, side by side in one page.
//
// Dynamic = the live layer composition (cloud raymarch + a screen-space star pass every frame).
// Static  = the whole composition GPU-baked once into an equirect texture; nothing touches the
//           skybox per frame afterwards.
//
// IMPORTANT: there is exactly ONE Skybox for the lifetime of the page. Switching modes must be an
// in-place material swap — tearing down and rebuilding the mesh would hide the very thing this demo
// is meant to show (and would make the leak/identity checks meaningless).
import * as THREE from "three/webgpu";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  Skybox,
  loadBundleFromDirectory,
  loadBundleFromUrl,
  loadBundleFromZip,
  loadSkyboxImageTextures,
  type Bundle,
  type LoadProgress,
  type SkyboxCoverageParams,
  type SkyboxManifestV2,
  type SkyboxStaticBakeQuality,
} from "skybox-studio-runtime";
// Enables starfield generation: registers the GPU bake-service factory + CPU sampler. Split out of
// the core so consumers that never use starfields don't pay for it.
import "skybox-studio-runtime/starfield";

import { createNightSkyManifest } from "./sample-scene";
import { createScenarioPane, type PaneState } from "./scenario2-pane";

// Bundle-backed scenes: a folder under public/ holding a manifest.json (plus hashed assets, if any).
const BUNDLE_PATHS: Record<string, string> = {
  bundle: "sample-project/",
  "moonlit-night": "moonlit-night/",
};

const app = document.getElementById("app") as HTMLDivElement;
const paneHost = document.getElementById("pane") as HTMLDivElement;
const statusEl = document.getElementById("status") as HTMLSpanElement;
const zipInput = document.getElementById("zip-input") as HTMLInputElement;

// MSAA is opt-in (?msaa=1): the scene is 13 triangles of full-screen sky with no geometric edges,
// so multisampling buys nothing visible while paying store/resolve bandwidth on the whole buffer.
const msaa = new URLSearchParams(window.location.search).has("msaa");
const renderer = new THREE.WebGPURenderer({ antialias: msaa });

renderer.setPixelRatio(window.devicePixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 100);
camera.position.set(0, 0, 1);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0, 0);
controls.enablePan = false;
controls.enableZoom = false; // scroll rotates instead of zooming (see wheel handler below)
controls.rotateSpeed = -0.4; // invert so dragging feels like grabbing the sky from inside
controls.minPolarAngle = 0.01;
controls.maxPolarAngle = Math.PI - 0.01;

renderer.domElement.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();

    const rotateSpeed = 0.0025;

    controls.rotateLeft(event.deltaX * rotateSpeed);
    controls.rotateUp(event.deltaY * rotateSpeed);
  },
  { passive: false },
);

const state: PaneState = {
  coveragePreset: "full",
  dpr: Math.min(3, window.devicePixelRatio),
  fov: 70,
  geometry: "sphere",
  hdr: false,
  mode: "dynamic",
  quality: "medium",
  source: "moonlit-night",
};

// NOTE: `setRenderer` is deliberately NOT called here. It creates the starfield and moon GPU bake
// services, which probe `renderer.backend.device` — and that does not exist until `renderer.init()`
// resolves. Wiring it up too early silently yields a sky with no stars and no moon.
const skybox = new Skybox();
let bundle: Bundle | null = null;
let startTime = performance.now();

scene.add(skybox);

function setStatus(message: string) {
  statusEl.textContent = message;
}

// `renderHeight` stays LOGICAL (CSS) pixels — that is the runtime's contract, and it is what keeps
// star cores a constant apparent size across displays. Device pixels enter separately, because the
// static bake needs the real drawing-buffer resolution to size its texture.
function applyViewport() {
  skybox.setViewport({
    devicePixelRatio: renderer.getPixelRatio(),
    renderHeight: window.innerHeight,
    verticalFovRadians: THREE.MathUtils.degToRad(camera.fov),
  });
}

function reportProgress(event: LoadProgress) {
  if (event.total > 0) {
    setStatus(`Loading assets ${event.loaded}/${event.total}…`);
  }
}

async function applyManifest(manifest: SkyboxManifestV2, current: Bundle | null) {
  skybox.fromManifest(manifest).setGeometry({ type: state.geometry }).load();

  if (current) {
    const textures = await loadSkyboxImageTextures(current, { onProgress: reportProgress });

    skybox.setImageTextures(Object.fromEntries(textures) as Record<string, THREE.Texture>);
  }

  applyViewport();
  startTime = performance.now();
  setStatus("");
}

async function loadSource(source: PaneState["source"]) {
  if (source === "night-sky") {
    bundle?.dispose();
    bundle = null;
    await applyManifest(createNightSkyManifest(), null);

    return;
  }

  try {
    setStatus("Loading bundle…");
    bundle?.dispose();
    bundle = await loadBundleFromUrl(new URL(BUNDLE_PATHS[source], window.location.href).href);
    state.geometry = bundle.manifest.geometry?.type ?? "sphere";
    await applyManifest(bundle.manifest as SkyboxManifestV2, bundle);
    pane.sync();
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error));
  }
}

const pane = createScenarioPane({
  callbacks: {
    onCoverageChange: (coverage: SkyboxCoverageParams | null) => {
      skybox.setStaticCoverage(coverage);
    },
    onDprChange: (dpr) => {
      renderer.setPixelRatio(dpr);
      resize();
    },
    onFovChange: (fov) => {
      camera.fov = fov;
      camera.updateProjectionMatrix();
      applyViewport();
    },
    onGeometryChange: (geometry) => {
      skybox.setGeometry({ type: geometry });
    },
    onHdrChange: (hdr) => {
      skybox.setStaticHdr(hdr);
    },
    onModeChange: (mode) => {
      skybox.setRenderMode(mode);
      setStatus(mode === "static" ? "Baking…" : "");
    },
    onOpenFolder: async () => {
      const picker = (window as unknown as { showDirectoryPicker?: () => Promise<unknown> })
        .showDirectoryPicker;

      if (!picker) {
        setStatus("Folder picker unavailable in this browser.");

        return;
      }

      try {
        const directory = (await picker()) as Parameters<typeof loadBundleFromDirectory>[0];

        bundle?.dispose();
        bundle = await loadBundleFromDirectory(directory);
        state.geometry = bundle.manifest.geometry?.type ?? "sphere";
        await applyManifest(bundle.manifest as SkyboxManifestV2, bundle);
      } catch (error) {
        if ((error as { name?: string }).name !== "AbortError") {
          setStatus(error instanceof Error ? error.message : String(error));
        }
      }
    },
    onOpenZip: () => zipInput.click(),
    onQualityChange: (quality: SkyboxStaticBakeQuality) => {
      skybox.setStaticQuality(quality);
    },
    onSourceChange: (source) => {
      void loadSource(source);
    },
  },
  container: paneHost,
  getInfo: () => skybox.getStaticBakeInfo(),
  isAnimated: () => skybox.isAnimated(),
  state,
});

// Readouts update when a bake lands or the animation state flips — never per frame.
skybox.addEventListener("staticbakechange" as never, () => {
  setStatus("");

  const info = skybox.getStaticBakeInfo();

  if (info) {
    pane.showEffectiveCoverage(info.coverage);
  }

  pane.refreshReadouts();
});
skybox.addEventListener("staticbakeerror" as never, (event) => {
  const error = (event as unknown as { error?: unknown }).error;

  setStatus(error instanceof Error ? error.message : String(error));
});

zipInput.addEventListener("change", async () => {
  const file = zipInput.files?.[0];

  if (!file) {
    return;
  }

  try {
    setStatus("Unzipping…");
    bundle?.dispose();
    bundle = await loadBundleFromZip(file);
    state.geometry = bundle.manifest.geometry?.type ?? "sphere";
    await applyManifest(bundle.manifest as SkyboxManifestV2, bundle);
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error));
  } finally {
    zipInput.value = "";
  }
});

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;

  renderer.setSize(width, height);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  applyViewport();
}

window.addEventListener("resize", resize);

function tick() {
  pane.stats.begin();
  controls.update();
  // Keep the dome centered on the camera: OrbitControls orbits at a radius around the origin, which
  // would otherwise leave the camera sitting on or outside the unit sphere.
  skybox.position.copy(camera.position);

  // Ask the runtime rather than inspecting the manifest. In static mode this is false and `update`
  // would be a no-op anyway — a real host would also stop its rAF loop entirely here.
  if (skybox.isAnimated()) {
    skybox.update((performance.now() - startTime) / 1000);
  }

  renderer.render(scene, camera);
  serviceCapture();
  pane.stats.end();

  const now = performance.now();

  if (lastFrameAt) {
    frameDurations.push(now - lastFrameAt);
    // ~10 minutes at 165Hz; enough for any measurement window without
    // growing without bound over a long-lived tab.
    if (frameDurations.length > 100000) {
      frameDurations.splice(0, frameDurations.length - 100000);
    }
  }

  lastFrameAt = now;
  requestAnimationFrame(tick);
}

// Handle for automated verification: pin the camera, capture frames inside the rAF callback (a
// WebGPU canvas has no preserveDrawingBuffer, so any capture outside that window is undefined), and
// read frame timings.
const frameDurations: number[] = [];
let captureRequest: ((data: ImageData) => void) | null = null;
let lastFrameAt = 0;

(window as unknown as { __demo: unknown }).__demo = {
  camera,
  capture: () =>
    new Promise<ImageData>((resolve) => {
      captureRequest = resolve;
    }),
  controls,
  frameStats: (droppedThresholdMs = 9) => {
    const sorted = [...frameDurations].sort((a, b) => a - b);

    return {
      count: sorted.length,
      droppedPct:
        sorted.length === 0
          ? 0
          : (100 * sorted.filter((ms) => ms > droppedThresholdMs).length) / sorted.length,
      p50: sorted[Math.floor(sorted.length * 0.5)] ?? 0,
      p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
    };
  },
  info: () => skybox.getStaticBakeInfo(),
  renderer,
  resetFrameStats: () => {
    frameDurations.length = 0;
  },
  scene,
  setMode: (mode: "dynamic" | "static") => {
    state.mode = mode;
    skybox.setRenderMode(mode);
    pane.sync();
  },
  skybox,
};

function serviceCapture() {
  if (!captureRequest) {
    return;
  }

  const source = renderer.domElement;
  const canvas = document.createElement("canvas");

  canvas.width = source.width;
  canvas.height = source.height;

  const context = canvas.getContext("2d")!;

  context.drawImage(source, 0, 0);

  const resolve = captureRequest;

  captureRequest = null;
  resolve(context.getImageData(0, 0, canvas.width, canvas.height));
}

async function main() {
  await renderer.init();
  // Only now does the backend exist, so the starfield/moon bake services can be created.
  skybox.setRenderer(renderer);
  renderer.setPixelRatio(state.dpr);
  resize();
  requestAnimationFrame(tick);
  await loadSource(state.source);
}

void main();
