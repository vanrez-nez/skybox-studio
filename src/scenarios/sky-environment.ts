import * as THREE from "three/webgpu";

import {
  createSkyboxGpuBakeService,
  evaluateSkyboxDirection,
  migrateManifestToV2,
  type SkyboxGpuBakeService,
  type SkyboxManifest,
  type SkyboxManifestLayer,
  type SkyboxManifestNode,
} from "@/runtime/index";
import {
  createStarfieldGpuBakeService,
  type StarfieldGpuBakeService,
} from "@/runtime/starfield";

const ENV_WIDTH = 1024;

/**
 * Rotation every lookup into the baked sky environment needs (`scene.environmentRotation`,
 * `material.envMapRotation`). The runtime's equirect centres -Z (u = 0.5 is straight ahead), while
 * three.js reads an equirect with +X at its centre: unrotated, reflections, sky lighting and the
 * sky-matched fog all came out a quarter turn off, so a moon ahead also lit the scene from the right.
 */
export const SKY_ENVIRONMENT_ROTATION = new THREE.Euler(0, Math.PI / 2, 0);
const ENV_HEIGHT = 512;
// Matches the cadence the runtime already uses to debounce starfield texture regeneration.
const REBAKE_DEBOUNCE_MS = 150;
// The summary reads every SUMMARY_STRIDE-th texel in both axes (256×128 of the 1024×512 bake):
// plenty for hemisphere averages, and cheap to decode from half floats.
const SUMMARY_STRIDE = 4;

/**
 * What Preview's lights need from the sky, measured from the same bake as the env map. Colours are
 * linear and may exceed 1.
 */
export type SkySummary = {
  /** Cosine-weighted mean over the upper hemisphere: the light a level surface receives from above. */
  sky: THREE.Color;
  /** The same over the lower hemisphere. */
  ground: THREE.Color;
  /** Luminance of `sky`, for scaling the key light with how bright the sky is. */
  brightness: number;
};

const luminance = (color: THREE.Color) =>
  0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;

/**
 * Hemisphere means of an equirect readback whose first row is the zenith (`firstRow: "zenith"`) or
 * the nadir. Each texel is weighted by its solid angle (sin θ) and its cosine to the vertical.
 */
export function summarizeEquirect(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
  {
    decode = (value: number) => value,
    firstRow = "zenith",
    stride = 1,
  }: {
    decode?: (value: number) => number;
    firstRow?: "nadir" | "zenith";
    stride?: number;
  } = {}
): SkySummary {
  const up = [0, 0, 0];
  const down = [0, 0, 0];
  let upWeight = 0;
  let downWeight = 0;

  for (let row = 0; row < height; row += stride) {
    const fromTop = (row + 0.5) / height;
    const polar = Math.PI * (firstRow === "zenith" ? fromTop : 1 - fromTop);
    const cosPolar = Math.cos(polar);
    const weight = Math.sin(polar) * Math.abs(cosPolar);
    const sums = cosPolar >= 0 ? up : down;

    if (weight <= 0) {
      continue;
    }

    for (let column = 0; column < width; column += stride) {
      const index = (row * width + column) * 4;

      for (let channel = 0; channel < 3; channel += 1) {
        const value = decode(pixels[index + channel] ?? 0);

        sums[channel] += Number.isFinite(value) ? Math.max(value, 0) * weight : 0;
      }

      if (cosPolar >= 0) {
        upWeight += weight;
      } else {
        downWeight += weight;
      }
    }
  }

  const sky = new THREE.Color().setRGB(
    up[0] / Math.max(upWeight, 1e-9),
    up[1] / Math.max(upWeight, 1e-9),
    up[2] / Math.max(upWeight, 1e-9),
    THREE.LinearSRGBColorSpace
  );
  const ground = new THREE.Color().setRGB(
    down[0] / Math.max(downWeight, 1e-9),
    down[1] / Math.max(downWeight, 1e-9),
    down[2] / Math.max(downWeight, 1e-9),
    THREE.LinearSRGBColorSpace
  );

  return { brightness: luminance(sky), ground, sky };
}

function collectLayers(
  nodes: SkyboxManifestNode[],
  predicate: (node: SkyboxManifestNode) => boolean,
  found: SkyboxManifestNode[] = []
): SkyboxManifestNode[] {
  nodes.forEach((node) => {
    if (node.type === "group") {
      if (node.enabled) {
        collectLayers(node.children, predicate, found);
      }

      return;
    }

    if (node.enabled && predicate(node)) {
      found.push(node);
    }
  });

  return found;
}

// Bakes the live sky to an equirect env map and prefilters it into a PMREM for image-based
// lighting. Runs on the MAIN viewport renderer — unlike the image-export path in BakePreview, which
// has to stand up its own offscreen renderer because it runs outside the scene.
export class SkyEnvironment {
  #renderer: THREE.WebGPURenderer;
  #skyboxService: SkyboxGpuBakeService | null;
  #starfieldService: StarfieldGpuBakeService | null;
  #pmrem: THREE.PMREMGenerator | null = null;
  #target: { dispose: () => void } | null = null;
  #prefiltered: THREE.Texture | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  // Bakes started and not yet finished (a newer request can start before an older one ends).
  #inFlight = 0;
  #disposed = false;
  #generation = 0;
  #onChange: (environment: THREE.Texture | null, summary: SkySummary | null) => void;

  constructor(
    renderer: THREE.WebGPURenderer,
    onChange: (environment: THREE.Texture | null, summary: SkySummary | null) => void
  ) {
    this.#renderer = renderer;
    this.#onChange = onChange;
    this.#skyboxService = createSkyboxGpuBakeService(renderer);
    this.#starfieldService = createStarfieldGpuBakeService(renderer);
  }

  get available(): boolean {
    return this.#skyboxService !== null;
  }

  /** True when no rebake is waiting or running: the last requested sky is the one applied. */
  get settled(): boolean {
    return this.#timer === null && this.#inFlight === 0;
  }

  // Debounced so dragging a gradient stop doesn't queue a bake per frame.
  requestRebake(manifest: SkyboxManifest, imageTextures?: Map<string, THREE.Texture>): void {
    if (this.#disposed || !this.#skyboxService) {
      return;
    }

    if (this.#timer !== null) {
      clearTimeout(this.#timer);
    }

    const generation = ++this.#generation;

    this.#timer = setTimeout(() => {
      this.#timer = null;
      void this.#bake(manifest, imageTextures, generation);
    }, REBAKE_DEBOUNCE_MS);
  }

  async #bake(
    manifest: SkyboxManifest,
    imageTextures: Map<string, THREE.Texture> | undefined,
    generation: number,
  ): Promise<void> {
    if (this.#disposed || !this.#skyboxService) {
      return;
    }

    this.#inFlight += 1;

    try {
      // Starfield layers are procedural at render time; the composition bake samples them as plain
      // textures, so they have to be baked first. The service owns and caches these — do not dispose.
      const starfieldTextures = new Map<string, THREE.Texture>();

      if (this.#starfieldService) {
        const service = this.#starfieldService;

        collectLayers(
          migrateManifestToV2(manifest).nodes,
          (node) => node.type === "starfield"
        ).forEach((layer) => {
          const params = (layer as { params: Parameters<typeof service.createBakeKey>[0] }).params;
          const key = service.createBakeKey(params, ENV_WIDTH);

          starfieldTextures.set(layer.id, service.bakeTexture(params, key, ENV_WIDTH));
        });
      }

      const moonTextures = await this.#skyboxService.prepareMoonTextures(manifest, ENV_HEIGHT);

      if (this.#disposed || generation !== this.#generation) {
        return;
      }

      const baked = this.#skyboxService.bakeRenderTarget(manifest, {
        height: ENV_HEIGHT,
        // Linear half-float so the PMREM has real range to work with.
        hdr: true,
        imageTextures,
        moonTextures,
        starfieldTextures,
        width: ENV_WIDTH,
        // Pre-flipped: three samples an equirect env map with v = 0 at the nadir, and the unflipped
        // bake has the zenith in its first row, which lit the terrain (and coloured the fog) with
        // the sky upside down.
        flipY: true,
      });

      const summary = await this.#summarize(baked.target);

      if (this.#disposed || generation !== this.#generation) {
        baked.dispose();
        return;
      }

      // The bake service leaves `mapping` at the default; equirect env maps must say so explicitly.
      baked.target.texture.mapping = THREE.EquirectangularReflectionMapping;

      const pmrem = this.#pmrem ?? new THREE.PMREMGenerator(this.#renderer);

      this.#pmrem = pmrem;
      pmrem.compileEquirectangularShader();

      const prefiltered = pmrem.fromEquirectangular(baked.target.texture).texture;

      this.#prefiltered?.dispose();
      this.#target?.dispose();
      this.#prefiltered = prefiltered;
      this.#target = baked;
      this.#onChange(prefiltered, summary);
    } catch (error) {
      // Never let a bake failure take the viewport down — the scenario just stays lit by the
      // explicit sun/ambient.
      console.warn("[scenario] Sky environment bake failed:", error);
    } finally {
      this.#inFlight -= 1;
    }
  }

  // Reads the bake back once (outside any frame: the bake runs from a timer) and averages it. A
  // failed readback leaves the lights on their manual values rather than failing the bake.
  async #summarize(target: THREE.RenderTarget): Promise<SkySummary | null> {
    try {
      const pixels = await this.#renderer.readRenderTargetPixelsAsync(
        target,
        0,
        0,
        ENV_WIDTH,
        ENV_HEIGHT
      );
      const decode =
        pixels instanceof Uint16Array
          ? (value: number) => THREE.DataUtils.fromHalfFloat(value)
          : undefined;

      // The bake is pre-flipped for three's env sampling (see #bake): its first row is the nadir.
      return summarizeEquirect(pixels, ENV_WIDTH, ENV_HEIGHT, {
        decode,
        firstRow: "nadir",
        stride: SUMMARY_STRIDE,
      });
    } catch (error) {
      console.warn("[scenario] Sky summary readback failed:", error);
      return null;
    }
  }

  dispose(): void {
    this.#disposed = true;
    this.#generation += 1;

    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }

    this.#prefiltered?.dispose();
    this.#prefiltered = null;
    this.#target?.dispose();
    this.#target = null;
    this.#pmrem?.dispose();
    this.#pmrem = null;
    this.#skyboxService?.dispose();
    this.#starfieldService?.dispose?.();
  }
}

type SkyLightLayer = Extract<SkyboxManifestLayer, { type: "moon" | "sun" }>;

export type SkyLightReference = {
  direction: THREE.Vector3;
  id: string;
  name: string;
  type: SkyLightLayer["type"];
};

// The layer list is already in the same top-to-bottom order shown by the editor. Pick one enabled
// celestial reference from that order so Preview never tries to represent both a sun and a moon.
// Spots remain artistic sky layers; only an authored Sun or Moon can own the terrain key light.
export function findSkyLightReference(manifest: SkyboxManifest): SkyLightReference | null {
  const [layer] = collectLayers(
    migrateManifestToV2(manifest).nodes,
    (node) => node.type === "sun" || node.type === "moon"
  ) as SkyLightLayer[];

  if (!layer) {
    return null;
  }

  const [x, y, z] =
    layer.type === "sun"
      ? layer.params.centerDirection
      : layer.params.placement.centerDirection;
  const direction = new THREE.Vector3(x, y, z);
  const lengthSquared = direction.lengthSq();

  if (!Number.isFinite(lengthSquared) || lengthSquared === 0) {
    return null;
  }

  direction.normalize();

  return {
    direction,
    id: layer.id,
    name: layer.name,
    type: layer.type,
  };
}

// Reads Preview's key light straight off the first Sun/Moon reference. A sun's tint is the
// composited sky colour in its direction; a moon's comes from the setup (see moonLightColor). The
// caller retains manual direction/colour as the no-reference fallback.
export function lightFromSky(
  manifest: SkyboxManifest
): (SkyLightReference & { color: THREE.Color }) | null {
  const reference = findSkyLightReference(manifest);

  if (!reference) {
    return null;
  }

  const color =
    (reference.type === "moon" ? moonLightColor(manifest, reference) : null) ??
    sampledSkyColor(manifest, reference.direction);
  // The sampled source can be arbitrarily bright; normalise so intensity stays the user's control.
  const peak = Math.max(color.r, color.g, color.b, 1);

  color.multiplyScalar(1 / peak);

  return { ...reference, color };
}

function sampledSkyColor(manifest: SkyboxManifest, direction: THREE.Vector3): THREE.Color {
  const [r, g, b] = evaluateSkyboxDirection(manifest, [direction.x, direction.y, direction.z]);

  // evaluateSkyboxDirection returns LINEAR rgb, which is what THREE.Color wants internally.
  return new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
}

// A moon's light colour. The moon disc is drawn from a GPU texture with no CPU sampler, so sampling
// the sky toward it (as for a sun) reads the dark sky behind the disc and leaves the key light
// nearly black. The colour comes from the setup instead: the tint of a Clouds light linked to this
// moon (the light the sky itself is lit with), else the moon's own base colour.
function moonLightColor(
  manifest: SkyboxManifest,
  reference: SkyLightReference
): THREE.Color | null {
  const nodes = migrateManifestToV2(manifest).nodes;
  const clouds = collectLayers(nodes, (node) => node.type === "clouds") as Array<
    Extract<SkyboxManifestLayer, { type: "clouds" }>
  >;

  for (const node of clouds) {
    const linked = [node.params.moon, node.params.sun].find(
      (light) => light.directionLayerId === reference.id
    );

    if (linked) {
      return new THREE.Color(linked.tint);
    }
  }

  const [moon] = collectLayers(nodes, (node) => node.id === reference.id) as Array<
    Extract<SkyboxManifestLayer, { type: "moon" }>
  >;

  return moon ? new THREE.Color(moon.params.baseColor) : null;
}
