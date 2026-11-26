import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";

import type { TerrainSurfaces } from "@/scenarios/terrain/surface-bake";
import { buildTerrainSurfaceNodes } from "@/scenarios/terrain/surface-shader";

// The terrain's surface, precomputed. The full material blend (classification weights, beach,
// height blend, hex tiling, triplanar rock, tint) runs ONCE per terrain build into two textures
// covering the whole terrain; per frame the terrain material only samples them. It is re-baked when
// an input changes (feature maps, landform, sea level, the baked surface materials) — never per
// frame, never on camera movement.
//
// Layout: Preview's eye never leaves the world origin (it only turns), so the atlas is laid out
// log-radially around it instead of uniformly: texel size grows in proportion to distance from the
// eye, as the ground's on-screen size shrinks. That gives centimetre-scale texels on the nearest
// ground and metre-scale ones toward the horizon from one 4K texture, where a uniform layout would
// smear the foreground. Atlas point q (−1..1 from the centre) holds the ground at horizontal
// distance r = r0·(e^(|q|·L) − 1) in q's direction, L chosen so |q| = 1 reaches the terrain's corners.

const { Fn, exp, length, log, max, texture: textureNode, uv, vec2, vec3, vec4 } = TSL as any;

/** Texels per side of the atlas. */
export const SURFACE_ATLAS_SIZE = 4096;
/** Distance (m) over which the layout stays near-uniform before texels start growing with range. */
const WARP_NEAR_METRES = 40;

/** ln(1 + R / r0) for a terrain whose farthest point is `R` metres from the eye. */
function warpRange(extent: number): number {
  return Math.log(1 + (extent * Math.SQRT1_2) / WARP_NEAR_METRES);
}

export type SurfaceAtlas = {
  /** Atlas uv of a world position (node): what the terrain material samples the atlas with. */
  coordinate: (positionWorld: THREE.Node) => THREE.Node;
  /** sRGB albedo in RGB (final terrain colour, tint and variation included), linear AO in A. */
  albedoAo: THREE.Texture;
  /** World-space normal encoded 0..1 in RGB (landform + surface detail), roughness in A. */
  normalRoughness: THREE.Texture;
  /**
   * Re-bakes the atlas from the given inputs. `landform` is the terrain geometry (its normals and
   * world heights are what the blend reads); `seaLevelY` is the sea's world Y.
   */
  bake: (inputs: SurfaceAtlasInputs) => void;
  dispose: () => void;
};

export type SurfaceAtlasInputs = {
  surfaces: TerrainSurfaces;
  coverage: THREE.Texture;
  tint: THREE.Texture;
  tintRange: number;
  /** Terrain-scale sky visibility on the feature-map uv (R), folded into the baked AO. */
  skyVisibility: THREE.Texture;
  landform: THREE.BufferGeometry;
  segments: number;
  extent: number;
  seaLevelY: number;
};

function createAtlasTarget(name: string, colorSpace: THREE.ColorSpace) {
  const target = new THREE.RenderTarget(SURFACE_ATLAS_SIZE, SURFACE_ATLAS_SIZE, {
    depthBuffer: false,
    generateMipmaps: true,
    magFilter: THREE.LinearFilter,
    minFilter: THREE.LinearMipmapLinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
  });

  target.texture.name = name;
  target.texture.colorSpace = colorSpace;
  target.texture.anisotropy = 8;

  return target;
}

/**
 * The landform as a texture on the mesh's uv: normal in RGB, world Y in A (half float, filtered),
 * one texel per vertex. Rows are flipped like the feature maps so uv (u, v) reads the vertex there.
 */
function landformTexture(geometry: THREE.BufferGeometry, segments: number): THREE.DataTexture {
  const size = segments + 1;
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const data = new Uint16Array(size * size * 4);

  for (let row = 0; row < size; row += 1) {
    // PlaneGeometry row 0 is the far edge (uv v = 1); texture row 0 is v = 0.
    const destination = (size - 1 - row) * size;

    for (let column = 0; column < size; column += 1) {
      const vertex = row * size + column;
      const texel = (destination + column) * 4;

      data[texel] = THREE.DataUtils.toHalfFloat(normal.getX(vertex));
      data[texel + 1] = THREE.DataUtils.toHalfFloat(normal.getY(vertex));
      data[texel + 2] = THREE.DataUtils.toHalfFloat(normal.getZ(vertex));
      data[texel + 3] = THREE.DataUtils.toHalfFloat(position.getY(vertex));
    }
  }

  const texture = new THREE.DataTexture(
    data,
    size,
    size,
    THREE.RGBAFormat,
    THREE.HalfFloatType
  );

  texture.colorSpace = THREE.NoColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  return texture;
}

export function createSurfaceAtlas(renderer: THREE.WebGPURenderer): SurfaceAtlas {
  const albedoAo = createAtlasTarget("Terrain surface albedo+AO", THREE.SRGBColorSpace);
  const normalRoughness = createAtlasTarget("Terrain surface normal+roughness", THREE.NoColorSpace);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const seaLevel = TSL.uniform(0);
  // ln(1 + R / r0) for the current extent, shared by the bake and the lookup.
  const range = TSL.uniform(warpRange(2400));
  let landform: THREE.DataTexture | null = null;
  let materials: { albedoAo: THREE.MeshBasicNodeMaterial; normalRoughness: THREE.MeshBasicNodeMaterial } | null =
    null;

  quad.frustumCulled = false;
  scene.add(quad);

  const buildMaterials = (inputs: SurfaceAtlasInputs, landformMap: THREE.DataTexture) => {
    // The blend branches (TSL If / variables), which only build inside an Fn; each pass gets its
    // own graph and picks its output.
    const surfaceFn = (pick: (surface: ReturnType<typeof buildTerrainSurfaceNodes>) => unknown) =>
      Fn(() => {
        // Atlas texel → world XZ (the inverse of `coordinate` below).
        const q = uv().sub(0.5).mul(2);
        const reach = length(q).max(1e-6);
        const distance = exp(reach.mul(range)).sub(1).mul(WARP_NEAR_METRES);
        const xz = q.div(reach).mul(distance);
        // World → mesh / feature-map uv: u runs along +X, v = 1 is the far edge (-Z).
        const meshUv = vec2(xz.x.div(inputs.extent).add(0.5), TSL.float(0.5).sub(xz.y.div(inputs.extent)));
        const terrain = textureNode(landformMap, meshUv);
        const position = vec3(xz.x, terrain.a, xz.y);
        // Ground per texel: radially from the warp's slope, around from the circumference. The
        // coarser of the two picks the surfaces' mip level: a single level can't filter
        // anisotropically, and detail finer than the radial texel aliases into blocks that the
        // terrain material then magnifies (worst on steep slopes facing the eye).
        const half = SURFACE_ATLAS_SIZE / 2;
        const radial = distance.add(WARP_NEAR_METRES).mul(range).div(half);
        const around = distance.div(reach).div(half);
        const metresPerTexel = max(radial, around);

        return pick(
          buildTerrainSurfaceNodes({
            coverage: inputs.coverage,
            featureUv: meshUv,
            geometryNormal: TSL.normalize(terrain.rgb),
            metresPerTexel,
            position,
            seaLevel,
            skyVisibility: inputs.skyVisibility,
            surfaces: inputs.surfaces,
            tint: inputs.tint,
            tintRange: inputs.tintRange,
          })
        );
      })();
    const make = (colorNode: unknown) => {
      const material = new THREE.MeshBasicNodeMaterial();

      material.colorNode = colorNode as never;
      // An opaque node material forces alpha to 1; NoBlending writes the alpha lane as is.
      material.blending = THREE.NoBlending;
      material.toneMapped = false;
      material.fog = false;
      material.depthTest = false;
      material.depthWrite = false;

      return material;
    };

    return {
      albedoAo: make(surfaceFn((surface) => vec4(surface.color, surface.ambientOcclusion))),
      normalRoughness: make(
        surfaceFn((surface) => vec4(surface.normalWorld.mul(0.5).add(0.5), surface.roughness))
      ),
    };
  };

  const render = (material: THREE.Material, target: THREE.RenderTarget) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
  };

  return {
    albedoAo: albedoAo.texture,
    normalRoughness: normalRoughness.texture,
    coordinate: (positionWorld): THREE.Node => {
      const xz = (positionWorld as any).xz;
      const distance = length(xz);
      const reach = log(distance.div(WARP_NEAR_METRES).add(1)).div(range);

      return xz.div(distance.max(1e-6)).mul(reach).mul(0.5).add(0.5);
    },
    bake: (inputs) => {
      landform?.dispose();
      landform = landformTexture(inputs.landform, inputs.segments);

      // Bakes are rare (an input changed), so the blend graph is simply rebuilt around the
      // current inputs each time; it binds its textures from the first compile.
      materials?.albedoAo.dispose();
      materials?.normalRoughness.dispose();
      materials = buildMaterials(inputs, landform);

      seaLevel.value = inputs.seaLevelY;
      range.value = warpRange(inputs.extent);

      const previousTarget = renderer.getRenderTarget();
      const previousAutoClear = renderer.autoClear;

      renderer.autoClear = true;
      render(materials.albedoAo, albedoAo);
      render(materials.normalRoughness, normalRoughness);
      renderer.setRenderTarget(previousTarget);
      renderer.autoClear = previousAutoClear;
    },
    dispose: () => {
      landform?.dispose();
      materials?.albedoAo.dispose();
      materials?.normalRoughness.dispose();
      quad.geometry.dispose();
      albedoAo.dispose();
      normalRoughness.dispose();
    },
  };
}

