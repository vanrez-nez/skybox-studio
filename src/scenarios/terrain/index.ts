import * as THREE from "three/webgpu";
import { positionWorld, texture as textureNode, transformNormalToView, uniform } from "three/tsl";

import {
  ISLAND_FLOOR_HEIGHT,
  pickTerrainSamplingParams,
  type TerrainMaps,
} from "@/scenarios/terrain/erosion";
import { createSea, SEA_RADIUS } from "@/scenarios/terrain/sea";
import { bakeTerrainSurfaces, type TerrainSurfaces } from "@/scenarios/terrain/surface-bake";
import { createSurfaceAtlas } from "@/scenarios/terrain/surface-atlas";
import { TERRAIN_TINT_RANGE } from "@/scenarios/terrain/surface";
import {
  createDefaultTerrainParams,
  resolveTerrainParams,
  SEA_LEVEL_TOP,
  type TerrainParams,
} from "@/scenarios/terrain/params";
import type { TerrainWorkerResult } from "@/scenarios/terrain/terrain-worker-protocol";
import {
  TerrainWorkerQueue,
  type TerrainWorkerPort,
} from "@/scenarios/terrain/terrain-worker-queue";
import { registerScenarioAddon, type ScenarioAddon } from "@/scenarios/scenario";

export const TERRAIN_SCENARIO_ID = "terrain";

const MAP_RESOLUTION = 512;
// Keep one mesh vertex per generated height sample. Downsampling the 512² filter output to 256²
// erased the smaller branching gullies before the renderer ever saw them.
const SEGMENTS = MAP_RESOLUTION - 1;
// The reference views the whole heightfield from well outside its surface. The preview must remain
// an environment view, but 25 units placed the camera close enough to magnify each 4.7-unit height
// texel into a broad smooth patch. This higher overlook retains a believable landscape horizon.
const EYE_HEIGHT = 80;

type TerrainRenderMaps = TerrainMaps & {
  skyVisibility: Uint8Array;
  tint: Uint8Array;
  weights: Uint8Array;
};

function samplingParamsEqual(previous: TerrainParams, next: TerrainParams): boolean {
  return (
    previous.creaseRounding === next.creaseRounding &&
    previous.erosionDetail === next.erosionDetail &&
    previous.erosionOctaves === next.erosionOctaves &&
    previous.erosionScale === next.erosionScale &&
    previous.erosionStrength === next.erosionStrength &&
    previous.frequency === next.frequency &&
    previous.gain === next.gain &&
    previous.gullyWeight === next.gullyWeight &&
    previous.octaves === next.octaves &&
    previous.ridgeRounding === next.ridgeRounding &&
    previous.seed === next.seed
  );
}

function terrainMapsFromResult(result: TerrainWorkerResult): TerrainRenderMaps {
  return {
    breakup: new Float32Array(result.breakup),
    erosion: new Float32Array(result.erosion),
    height: new Float32Array(result.height),
    resolution: result.resolution,
    ridgeMap: new Float32Array(result.ridgeMap),
    skyVisibility: new Uint8Array(result.skyVisibility),
    tint: new Uint8Array(result.tint),
    trees: new Float32Array(result.trees),
    weights: new Uint8Array(result.weights),
  };
}

function sampleTerrainMap(
  values: Float32Array,
  resolution: number,
  u: number,
  v: number
): number {
  const x = Math.min(resolution - 1, Math.max(0, u * (resolution - 1)));
  const y = Math.min(resolution - 1, Math.max(0, v * (resolution - 1)));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, resolution - 1);
  const y1 = Math.min(y0 + 1, resolution - 1);
  const tx = x - x0;
  const ty = y - y0;
  const top = (values[y0 * resolution + x0] ?? 0) * (1 - tx) +
    (values[y0 * resolution + x1] ?? 0) * tx;
  const bottom = (values[y1 * resolution + x0] ?? 0) * (1 - tx) +
    (values[y1 * resolution + x1] ?? 0) * tx;

  return top * (1 - ty) + bottom * ty;
}

/** Normalized height of the sea surface for a `seaLevel` of 0..1. */
function seaHeight(params: TerrainParams) {
  return ISLAND_FLOOR_HEIGHT + (SEA_LEVEL_TOP - ISLAND_FLOOR_HEIGHT) * params.seaLevel;
}

// World Y of a sampled height: the eye sits EYE_HEIGHT above the map's centre, or above the sea
// when the sea is higher, so a flooded centre never puts the camera under water. Shared by the
// heightfield and the sea so they keep one vertical frame.
function terrainWorldY(params: TerrainParams, maps: TerrainMaps) {
  const originHeight = Math.max(
    sampleTerrainMap(maps.height, maps.resolution, 0.5, 0.5),
    seaHeight(params)
  );

  return (height: number) => (height - originHeight) * params.reliefHeight - EYE_HEIGHT;
}

function buildTerrainGeometry(params: TerrainParams, maps: TerrainMaps): THREE.BufferGeometry {
  if (maps.resolution !== MAP_RESOLUTION) {
    throw new Error(
      `Expected a ${MAP_RESOLUTION}x${MAP_RESOLUTION} terrain map, received ${maps.resolution}.`
    );
  }

  const geometry = new THREE.PlaneGeometry(params.extent, params.extent, SEGMENTS, SEGMENTS);

  geometry.rotateX(-Math.PI / 2);

  const position = geometry.attributes.position as THREE.BufferAttribute;
  const toWorldY = terrainWorldY(params, maps);

  for (let index = 0; index < position.count; index += 1) {
    const column = index % (SEGMENTS + 1);
    const row = Math.floor(index / (SEGMENTS + 1));
    const height = sampleTerrainMap(
      maps.height,
      maps.resolution,
      column / SEGMENTS,
      row / SEGMENTS
    );

    position.setY(index, toWorldY(height));
  }

  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return geometry;
}

/** Feature map: one texel per ~5 m, deciding which material covers the ground. */
function buildTerrainFeatureTexture(
  data: Uint8Array,
  resolution: number,
  name: string,
  maxAnisotropy: number
): THREE.DataTexture {
  const texture = new THREE.DataTexture(
    data,
    resolution,
    resolution,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );

  texture.name = name;
  // Coverage and tint are data, not colour: no sRGB decode.
  texture.colorSpace = THREE.NoColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = maxAnisotropy;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;

  return texture;
}

export const terrainScenarioAddon: ScenarioAddon<TerrainParams> = {
  id: TERRAIN_SCENARIO_ID,
  displayName: "Terrain",
  createDefaultParams: createDefaultTerrainParams,
  build: (context, initialParams) => {
    const params = resolveTerrainParams(initialParams);
    const maxAnisotropy = context.renderer.getMaxAnisotropy();
    // The surface is precomputed (surface-atlas.ts): the blend runs once per input change into two
    // terrain-wide textures, and this material only samples them. It stays hidden until the first
    // bake rather than showing an untextured surface.
    const material = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
    const atlas = createSurfaceAtlas(context.renderer);
    // Terrain panel "Roughness", scaling the surfaces' own baked roughness.
    const roughnessScale = uniform(params.roughness);
    let currentSeaY = 0;
    let materialReady = false;
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // The island's coast sinks below this sea, which reaches the horizon (see sea.ts).
    const sea = createSea();
    sea.mesh.visible = false;
    const root = new THREE.Group();
    root.add(mesh, sea.mesh);
    const worker = new Worker(new URL("./terrain.worker.ts", import.meta.url), { type: "module" });
    let currentMaps: TerrainRenderMaps | null = null;
    let currentFeatureTextures: THREE.DataTexture[] = [];
    let currentSurfaces: TerrainSurfaces | null = null;
    let currentParams = params;
    let disposed = false;

    // `rebake` re-runs the surface atlas for the new landform (callers that bake right after pass
    // false, so one change bakes once).
    const applyGeometry = (maps: TerrainRenderMaps, rebake = true) => {
      const geometry = buildTerrainGeometry(currentParams, maps);

      mesh.geometry.dispose();
      mesh.geometry = geometry;
      const seaY = terrainWorldY(currentParams, maps)(seaHeight(currentParams));

      currentSeaY = seaY;
      sea.setLevel(seaY);
      sea.mesh.visible = true;

      if (rebake) {
        applySurface();
      }

      // The sea reaches well past Preview's default far plane; widen it to the sea's rim (the app
      // resets it whenever Preview is entered).
      const viewDistance = SEA_RADIUS * 1.05;

      if (context.camera.far < viewDistance) {
        context.camera.far = viewDistance;
        context.camera.updateProjectionMatrix();
      }
    };

    // Paint the material tiles with exactly the coverage produced by the source classification.
    // Letting tile grain choose a winner created large material islands unrelated to height or
    // slope, which is why the previous colours visibly disagreed with the landform.
    const applyMaps = (maps: TerrainRenderMaps) => {
      const weightsTexture = buildTerrainFeatureTexture(
        maps.weights,
        maps.resolution,
        "Terrain material coverage",
        maxAnisotropy
      );
      const tintTexture = buildTerrainFeatureTexture(
        maps.tint,
        maps.resolution,
        "Terrain tint",
        maxAnisotropy
      );

      const skyVisibilityTexture = buildTerrainFeatureTexture(
        maps.skyVisibility,
        maps.resolution,
        "Terrain sky visibility",
        maxAnisotropy
      );

      applyGeometry(maps, false);

      for (const texture of currentFeatureTextures) {
        texture.dispose();
      }
      currentFeatureTextures = [weightsTexture, tintTexture, skyVisibilityTexture];

      applySurface();
    };

    // Bakes the surface atlas from the current feature maps, landform and sea level; needs the
    // baked surface materials too, so whichever arrives last triggers the first bake.
    const applySurface = () => {
      const [weightsTexture, tintTexture, skyVisibilityTexture] = currentFeatureTextures;

      if (
        !currentSurfaces ||
        !weightsTexture ||
        !tintTexture ||
        !skyVisibilityTexture ||
        !mesh.geometry.getAttribute("position")
      ) {
        return;
      }

      atlas.bake({
        coverage: weightsTexture,
        extent: currentParams.extent,
        landform: mesh.geometry,
        seaLevelY: currentSeaY,
        segments: SEGMENTS,
        skyVisibility: skyVisibilityTexture,
        surfaces: currentSurfaces,
        tint: tintTexture,
        tintRange: TERRAIN_TINT_RANGE,
      });

      if (!materialReady) {
        const atlasUv = atlas.coordinate(positionWorld);
        const albedoAo = textureNode(atlas.albedoAo, atlasUv);
        const normalRoughness = textureNode(atlas.normalRoughness, atlasUv);

        material.colorNode = albedoAo.rgb;
        material.aoNode = albedoAo.a;
        material.normalNode = transformNormalToView(normalRoughness.rgb.mul(2).sub(1).normalize());
        material.roughnessNode = normalRoughness.a.mul(roughnessScale).clamp(0.02, 1);
        // Runevision's renderer always adds sky ambient, sun bounce and atmosphere. A small
        // terrain-only floor keeps that readability; it scales with the sky's light level so a
        // night sky does not leave the ground glowing brighter than anything lighting it, and with
        // the baked occlusion like the sky light it stands in for, so hollows stay darker.
        material.emissiveNode = albedoAo.rgb.mul(albedoAo.a).mul(0.1).mul(context.skyLightLevel);
        material.needsUpdate = true;
        materialReady = true;
      }

      mesh.visible = true;
      context.requestRender();
    };

    const queue = new TerrainWorkerQueue({
      worker: worker as unknown as TerrainWorkerPort,
      onError: (message) => {
        console.error(`[Terrain] ${message}`);
      },
      onResult: (result) => {
        if (disposed) {
          return;
        }

        currentMaps = terrainMapsFromResult(result);
        applyMaps(currentMaps);
        context.requestRender();
      },
    });

    mesh.name = "Terrain";
    mesh.visible = false;
    bakeTerrainSurfaces(context.renderer).then(
      (surfaces) => {
        if (disposed) {
          return;
        }

        currentSurfaces = surfaces;
        applySurface();
      },
      (error) => console.error("[Terrain] Surface materials failed to bake:", error)
    );
    queue.request(
      pickTerrainSamplingParams(params),
      MAP_RESOLUTION,
      params.reliefHeight / params.extent
    );

    return {
      root,
      // Settled once the latest landform is generated and its surface baked onto the mesh.
      isSettled: () => queue.idle && currentSurfaces !== null && materialReady && mesh.visible,
      setEnvironment: (environment) => sea.setEnvironment(environment),
      update: (value) => {
        const next = resolveTerrainParams(value);
        const requiresSampling = !samplingParamsEqual(currentParams, next);
        // The sea level can lift the eye (see terrainWorldY), so it re-projects like relief does.
        const requiresProjection =
          currentParams.extent !== next.extent ||
          currentParams.reliefHeight !== next.reliefHeight ||
          currentParams.seaLevel !== next.seaLevel;
        const requiresSurfaceClassification =
          currentParams.reliefHeight / currentParams.extent !==
          next.reliefHeight / next.extent;

        currentParams = next;
        roughnessScale.value = next.roughness;

        if (requiresProjection && currentMaps) {
          applyGeometry(currentMaps);
        }

        if (requiresSampling || requiresSurfaceClassification) {
          queue.request(
            pickTerrainSamplingParams(next),
            MAP_RESOLUTION,
            next.reliefHeight / next.extent
          );
        }
      },
      dispose: () => {
        disposed = true;
        queue.dispose();
        mesh.geometry.dispose();
        sea.dispose();
        atlas.dispose();

        for (const texture of currentFeatureTextures) {
          texture.dispose();
        }

        material.dispose();
      },
    };
  },
};

registerScenarioAddon(terrainScenarioAddon);
