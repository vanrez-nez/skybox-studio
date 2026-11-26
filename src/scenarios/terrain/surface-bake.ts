import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import {
  bakeService,
  defaultRegistry,
  MaterialGraphSession,
  type MaterialGraphDocument,
} from "material-designer-runtime";

import grassDocument from "@/scenarios/terrain/surfaces/grass.json";
import rockDocument from "@/scenarios/terrain/surfaces/rock.json";
import sandDocument from "@/scenarios/terrain/surfaces/sand.json";
import snowDocument from "@/scenarios/terrain/surfaces/snow.json";
import soilDocument from "@/scenarios/terrain/surfaces/soil.json";

// The terrain's surface materials are Material Designer graphs (surfaces/*.json, editable in the
// Material Designer app), baked to PBR textures on the preview's own renderer — procedural end to
// end, no image assets. The terrain shader blends them by the feature maps (see surface-shader.ts).

const { sRGBTransferEOTF, texture: textureNode, uv, vec4 } = TSL as any;

export const TERRAIN_SURFACE_IDS = ["rock", "soil", "grass", "snow", "sand"] as const;

export type TerrainSurfaceId = (typeof TERRAIN_SURFACE_IDS)[number];

/**
 * One surface, repacked from the bake into two mipmapped textures so the terrain shader stays
 * within WebGPU's default 16 sampled textures per stage (five surfaces × the bake's three maps,
 * plus the feature maps, sky and shadows, would not).
 */
export type TerrainSurfaceTextures = {
  /** sRGB albedo in RGB, linear height in A. */
  albedoHeight: THREE.Texture;
  /** Tangent-space normal X/Y encoded 0..1 in RG (Z is rebuilt), roughness in B, AO in A. */
  normalRoughnessAo: THREE.Texture;
};

export type TerrainSurfaces = Record<TerrainSurfaceId, TerrainSurfaceTextures>;

const DOCUMENTS: Record<TerrainSurfaceId, unknown> = {
  grass: grassDocument,
  rock: rockDocument,
  sand: sandDocument,
  snow: snowDocument,
  soil: soilDocument,
};

/** Baked size of every surface; the graphs tile, so this is texels per tile repeat. */
const SURFACE_SIZE = 1024;

let baking: { promise: Promise<TerrainSurfaces>; renderer: unknown } | null = null;

function createPackedTarget(name: string, colorSpace: THREE.ColorSpace) {
  const target = new THREE.RenderTarget(SURFACE_SIZE, SURFACE_SIZE, {
    depthBuffer: false,
    generateMipmaps: true,
    magFilter: THREE.LinearFilter,
    minFilter: THREE.LinearMipmapLinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
  });

  target.texture.name = name;
  // sRGB storage decodes RGB on sampling and leaves alpha linear, which is what height needs.
  target.texture.colorSpace = colorSpace;
  target.texture.anisotropy = 8;

  return target;
}

/** Renders `colorNode` (sampled over the unit square) into `target`, outside any frame. */
function renderPack(renderer: THREE.WebGPURenderer, colorNode: unknown, target: THREE.RenderTarget) {
  const material = new THREE.MeshBasicNodeMaterial();

  material.colorNode = colorNode as never;
  // An opaque node material forces alpha to 1; NoBlending writes the alpha lane (height / AO) as is.
  material.blending = THREE.NoBlending;
  material.toneMapped = false;
  material.fog = false;
  material.depthTest = false;
  material.depthWrite = false;

  const scene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const previousTarget = renderer.getRenderTarget();
  const previousAutoClear = renderer.autoClear;

  quad.frustumCulled = false;
  scene.add(quad);
  renderer.autoClear = true;
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  renderer.setRenderTarget(previousTarget);
  renderer.autoClear = previousAutoClear;
  quad.geometry.dispose();
  material.dispose();
}

async function bakeSurface(
  renderer: THREE.WebGPURenderer,
  id: TerrainSurfaceId
): Promise<TerrainSurfaceTextures> {
  const session = new MaterialGraphSession(
    DOCUMENTS[id] as MaterialGraphDocument,
    defaultRegistry
  );
  const set = await bakeService.bake(session, { label: `terrain-${id}`, size: SURFACE_SIZE });
  const color = set.texture("baseColor");
  const normal = set.texture("normal");
  // Packed bake fields: R ambient occlusion, G roughness, B metalness, A height.
  const fields = set.texture("roughness");

  if (!color || !normal || !fields) {
    set.dispose();
    throw new Error(`Terrain surface "${id}" did not bake colour, normal and packed fields.`);
  }

  const albedoHeight = createPackedTarget(`Terrain ${id} albedo+height`, THREE.SRGBColorSpace);
  const normalRoughnessAo = createPackedTarget(`Terrain ${id} normal+roughness+AO`, THREE.NoColorSpace);
  const coordinate = uv();
  const fieldSample = textureNode(fields, coordinate);
  const normalSample = textureNode(normal, coordinate);

  // The baked colour holds sRGB-encoded values; decode to linear so the sRGB target stores them
  // once (sampled as-is they came out one encode too bright: washed-out, silvery terrain).
  renderPack(
    renderer,
    vec4(sRGBTransferEOTF(textureNode(color, coordinate).rgb), fieldSample.a),
    albedoHeight
  );
  renderPack(
    renderer,
    vec4(normalSample.x, normalSample.y, fieldSample.g, fieldSample.r),
    normalRoughnessAo
  );
  // The packed copies are all the terrain keeps; the bake's own targets can go.
  set.dispose();

  return {
    albedoHeight: albedoHeight.texture,
    normalRoughnessAo: normalRoughnessAo.texture,
  };
}

/**
 * Bakes every terrain surface once per renderer and caches the result for the page's lifetime
 * (shared by every terrain build). Runs from the scenario build, outside any frame, one surface
 * after another: the bake service serializes them anyway.
 */
export function bakeTerrainSurfaces(renderer: THREE.WebGPURenderer): Promise<TerrainSurfaces> {
  if (baking && baking.renderer === renderer) {
    return baking.promise;
  }

  bakeService.attachRenderer(renderer as never);

  const promise = (async () => {
    const surfaces = {} as TerrainSurfaces;

    for (const id of TERRAIN_SURFACE_IDS) {
      surfaces[id] = await bakeSurface(renderer, id);
    }

    return surfaces;
  })();

  baking = { promise, renderer };
  promise.catch(() => {
    if (baking?.promise === promise) {
      baking = null;
    }
  });

  return promise;
}
