import type * as THREE from "three/webgpu";
import * as TSL from "three/tsl";

import type { TerrainSurfaces, TerrainSurfaceTextures } from "@/scenarios/terrain/surface-bake";

// TSL's typings can't follow these mixed scalar/vector graphs; the nodes are untyped here, as in the
// rest of the terrain shader code.
const {
  If,
  abs,
  dot,
  float,
  floor,
  fract,
  log2,
  max,
  mix,
  mx_noise_float,
  normalize,
  pow,
  sin,
  smoothstep,
  sqrt,
  step,
  texture: textureNode,
  vec2,
  vec3,
  vec4,
} = TSL as any;

// Blends the baked surface materials over the terrain. Where each one goes is the feature
// classification (the coverage map: rock / soil / grass / snow, from slope, height, erosion and
// drainage) plus a sand band along the shore; how they meet is a height blend on each material's
// own relief, so grass grows up between stones and snow settles into hollows instead of the
// materials cross-fading. Hex tiling (below) keeps any one tile from reading as a repeat, broad
// world-space noise varies the brightness across the land, and rock is projected from the side on
// steep faces so cliffs don't smear.
//
// This is not run per frame: surface-atlas.ts evaluates it once per terrain build into textures
// covering the whole terrain, which the terrain material then just samples. Inputs are therefore
// explicit (position, terrain normal, feature-map coordinate) rather than mesh attributes, and the
// mip level comes from the bake's own texel size. Work that doesn't contribute to a texel is still
// branched away (a material with no weight there, a rock projection facing away, a negligible hex
// copy) to keep the bake short.

type Node = any;

/** World metres per repeat of each surface (their graphs are authored at these sizes). */
const TILE_METRES = { grass: 9, rock: 90, sand: 11, snow: 24, soil: 9 } as const;
// Hex tiling (Mikkelsen, "Practical Real-Time Hex-Tiling"): every lookup blends three copies of
// the texture, each shifted by a random offset chosen per vertex of a triangular grid, so no two
// neighbouring patches share an alignment and the tile grid disappears. Cells per texture repeat,
// and how sharply each cell's own copy dominates its centre (higher: less blur between copies).
const HEX_CELLS_PER_TILE = 1.7;
const HEX_BLEND_SHARPNESS = 4;
/** Hex copies weighted below this are skipped (their weights are renormalized without them). */
const HEX_MIN_WEIGHT = 0.02;
/** Texels per side of every baked surface texture (surface-bake.ts SURFACE_SIZE). */
const SURFACE_TEXELS = 1024;
// Broad brightness variation across the land, from world-space noise at two scales (metres), so
// large patches come from the world rather than from any tile.
const MACRO_NOISE_METRES = [35, 120] as const;
const MACRO_BRIGHTNESS = [0.84, 1.14] as const;
// Height blend: how far a material's relief (centred on zero, so no material wins merely by being
// taller overall) can push it over its neighbour, and how soft the seam. Kept small next to the
// coverage weights so the classification still decides where each material is.
const HEIGHT_BLEND_STRENGTH = 0.3;
const HEIGHT_BLEND_DEPTH = 0.2;
/** Materials weighted below this at a pixel are not sampled there at all. */
const LAYER_MIN_WEIGHT = 0.001;
// The beach: sand up to this far above the sea, on slopes gentle enough to hold it.
const BEACH_METRES = 14;
const BEACH_MAX_STEEPNESS = 0.45;
// Triplanar sharpness for rock: higher keeps each projection to the faces it suits.
const TRIPLANAR_SHARPNESS = 8;
/** Rock projections weighted below this are skipped. */
const TRIPLANAR_MIN_WEIGHT = 0.02;

/** One surface sampled at one coordinate: `fields` is (AO, roughness, height). */
type Sample = { color: Node; fields: Node; normal: Node };

/** A pseudo-random offset in [0, 1)² for a hex-grid vertex. */
function vertexOffset(vertex: Node): Node {
  return fract(
    sin(vec2(dot(vertex, vec2(127.1, 311.7)), dot(vertex, vec2(269.5, 183.3)))).mul(43758.5453)
  );
}

/** Mip level matching `metresPerTexel` (a node) of output on a surface repeating every `tileMetres`. */
function mipLevel(metresPerTexel: Node, tileMetres: number): Node {
  return log2(metresPerTexel.mul(SURFACE_TEXELS / tileMetres).max(1e-6)).max(0);
}

/**
 * Hex-tiled lookup of one surface at `uv`, read at mip `level` (from the unshifted uv, so the
 * per-cell offsets don't break mip selection into seams). Copies with negligible weight are skipped.
 */
function hexSample(surface: TerrainSurfaceTextures, uv: Node, level: Node): Sample {
  const st = uv.mul(HEX_CELLS_PER_TILE);
  const skewed = vec2(st.x, st.x.mul(-0.57735027).add(st.y.mul(1.15470054)));
  const base = floor(skewed);
  const local = fract(skewed);
  const z = float(1).sub(local.x).sub(local.y);
  const side = step(0, z.negate());
  const sign = side.mul(2).sub(1);
  const raw = pow(
    vec3(z.negate().mul(sign), side.sub(local.y.mul(sign)), side.sub(local.x.mul(sign))).max(0),
    vec3(HEX_BLEND_SHARPNESS)
  );
  const weights = raw.div(raw.x.add(raw.y).add(raw.z).max(1e-5));
  const vertices = [
    base.add(vec2(side, side)),
    base.add(vec2(side, float(1).sub(side))),
    base.add(vec2(float(1).sub(side), side)),
  ];
  const vertexWeights = [weights.x, weights.y, weights.z];
  const albedoHeight = vec4(0).toVar();
  const packed = vec4(0).toVar();
  const included = float(0).toVar();

  vertices.forEach((vertex, index) => {
    const weight = vertexWeights[index];

    If(weight.greaterThan(HEX_MIN_WEIGHT), () => {
      const shifted = uv.add(vertexOffset(vertex));

      albedoHeight.addAssign(textureNode(surface.albedoHeight, shifted).level(level).mul(weight));
      packed.addAssign(textureNode(surface.normalRoughnessAo, shifted).level(level).mul(weight));
      included.addAssign(weight);
    });
  });

  const albedoHeightMean = albedoHeight.div(included.max(1e-5));
  const packedMean = packed.div(included.max(1e-5));
  const xy = packedMean.xy.mul(2).sub(1);

  return {
    color: albedoHeightMean.rgb,
    fields: vec3(packedMean.a, packedMean.b, albedoHeightMean.a),
    normal: vec3(xy, sqrt(max(float(1).sub(xy.dot(xy)), 0))),
  };
}

// Whiteout blend of a tangent-space normal onto the surface normal for a projection whose uv is
// (axis a, axis b) of world space, returned in world xyz.
function whiteout(tangent: Node, n: Node, axes: "xz" | "zy" | "xy"): Node {
  if (axes === "xz") {
    return vec3(tangent.x.add(n.x), abs(tangent.z).mul(n.y), tangent.y.add(n.z));
  }

  if (axes === "zy") {
    return vec3(abs(tangent.z).mul(n.x), tangent.y.add(n.y), tangent.x.add(n.z));
  }

  return vec3(tangent.x.add(n.x), tangent.y.add(n.y), abs(tangent.z).mul(n.z));
}

/** Variables a branch fills in: zero (and weightless) wherever the branch is skipped. */
function sampleVars(): Sample {
  return { color: vec3(0).toVar(), fields: vec3(0).toVar(), normal: vec3(0).toVar() };
}

function addWeighted(target: Sample, source: Sample, weight: Node) {
  target.color.addAssign(source.color.mul(weight));
  target.fields.addAssign(source.fields.mul(weight));
  target.normal.addAssign(source.normal.mul(weight));
}

export type TerrainSurfaceNodes = {
  color: Node;
  normalWorld: Node;
  roughness: Node;
  ambientOcclusion: Node;
};

export type TerrainSurfaceInputs = {
  surfaces: TerrainSurfaces;
  coverage: THREE.Texture;
  tint: THREE.Texture;
  tintRange: number;
  /** Terrain-scale sky visibility (R) on the feature-map uv: multiplies the surfaces' own AO. */
  skyVisibility: THREE.Texture;
  /** World Y of the sea surface. */
  seaLevel: Node;
  /** World position of the surface point. */
  position: Node;
  /** Unit terrain normal (the landform's, before surface detail) at that point. */
  geometryNormal: Node;
  /** Coordinate of that point in the coverage / tint maps. */
  featureUv: Node;
  /** World metres (horizontal) covered by one output texel there: picks the surfaces' mip level. */
  metresPerTexel: Node;
};

export function buildTerrainSurfaceNodes({
  surfaces,
  coverage: coverageTexture,
  tint: tintTexture,
  tintRange,
  skyVisibility,
  seaLevel,
  position,
  geometryNormal,
  featureUv,
  metresPerTexel,
}: TerrainSurfaceInputs): TerrainSurfaceNodes {
  const coverage = textureNode(coverageTexture, featureUv);
  const tint = textureNode(tintTexture, featureUv);
  const macro = mx_noise_float(vec3(position.xz.div(MACRO_NOISE_METRES[0]), 0.5))
    .mul(0.6)
    .add(mx_noise_float(vec3(position.xz.div(MACRO_NOISE_METRES[1]), 7.3)).mul(0.4));
  const brightness = mix(
    float(MACRO_BRIGHTNESS[0]),
    float(MACRO_BRIGHTNESS[1]),
    smoothstep(-0.45, 0.45, macro)
  );

  // Coverage from the classification, with the beach taking over gentle ground near the sea.
  const steepness = float(1).sub(geometryNormal.y);
  const beach = float(1)
    .sub(smoothstep(1, BEACH_METRES, position.y.sub(seaLevel)))
    .mul(float(1).sub(smoothstep(BEACH_MAX_STEEPNESS * 0.6, BEACH_MAX_STEEPNESS, steepness)))
    .toVar();
  const inland = float(1).sub(beach);
  const total = coverage.r.add(coverage.g).add(coverage.b).add(coverage.a).max(0.0001);
  const weights = {
    grass: coverage.b.div(total).mul(inland).toVar(),
    rock: coverage.r.div(total).mul(inland).toVar(),
    sand: beach,
    snow: coverage.a.div(total).mul(inland).toVar(),
    soil: coverage.g.div(total).mul(inland).toVar(),
  };

  // Every uv and its mip level up front.
  const planarUv = (metres: number) => position.xz.div(metres);
  const uv = {
    grass: planarUv(TILE_METRES.grass),
    rockX: position.zy.div(TILE_METRES.rock),
    rockY: position.xz.div(TILE_METRES.rock),
    rockZ: position.xy.div(TILE_METRES.rock),
    sand: planarUv(TILE_METRES.sand),
    snow: planarUv(TILE_METRES.snow),
    soil: planarUv(TILE_METRES.soil),
  };
  const tileOf: Record<keyof typeof uv, number> = {
    grass: TILE_METRES.grass,
    rockX: TILE_METRES.rock,
    rockY: TILE_METRES.rock,
    rockZ: TILE_METRES.rock,
    sand: TILE_METRES.sand,
    snow: TILE_METRES.snow,
    soil: TILE_METRES.soil,
  };
  // A side projection covers more surface per horizontal texel the steeper the face.
  const sideMetresPerTexel = metresPerTexel.div(geometryNormal.y.max(0.25));
  const level = Object.fromEntries(
    Object.keys(uv).map((key) => [
      key,
      mipLevel(
        key === "rockX" || key === "rockZ" ? sideMetresPerTexel : metresPerTexel,
        tileOf[key as keyof typeof uv]
      ).toVar(),
    ])
  ) as Record<keyof typeof uv, Node>;

  // Top-down surfaces (soil, grass, snow, sand), sampled only where they have weight.
  const planar = (id: "grass" | "sand" | "snow" | "soil"): Sample => {
    const result = sampleVars();

    If(weights[id].greaterThan(LAYER_MIN_WEIGHT), () => {
      const tiled = hexSample(surfaces[id], uv[id], level[id]);

      result.color.assign(tiled.color);
      result.fields.assign(tiled.fields);
      result.normal.assign(whiteout(tiled.normal, geometryNormal, "xz"));
    });

    return result;
  };

  // Rock: triplanar, so steep faces get a side projection instead of a vertical smear; each
  // projection is sampled only where it contributes. Rock alone carries the map's relief
  // darkening (tint alpha).
  const rock = (() => {
    const result = sampleVars();

    If(weights.rock.greaterThan(LAYER_MIN_WEIGHT), () => {
      const blend = pow(abs(geometryNormal), vec3(TRIPLANAR_SHARPNESS));
      const projection = blend.div(blend.x.add(blend.y).add(blend.z));
      const accumulated = sampleVars();
      const included = float(0).toVar();
      const projections: Array<[Node, Node, Node, "zy" | "xz" | "xy"]> = [
        [projection.x, uv.rockX, level.rockX, "zy"],
        [projection.y, uv.rockY, level.rockY, "xz"],
        [projection.z, uv.rockZ, level.rockZ, "xy"],
      ];

      for (const [weight, coordinate, mip, axes] of projections) {
        If(weight.greaterThan(TRIPLANAR_MIN_WEIGHT), () => {
          const tiled = hexSample(surfaces.rock, coordinate, mip);

          addWeighted(
            accumulated,
            { ...tiled, normal: whiteout(tiled.normal, geometryNormal, axes) },
            weight
          );
          included.addAssign(weight);
        });
      }

      const norm = included.max(1e-5);

      result.color.assign(accumulated.color.div(norm).mul(tint.a));
      result.fields.assign(accumulated.fields.div(norm));
      result.normal.assign(accumulated.normal.div(norm));
    });

    return result;
  })();

  const layers: Array<{ sample: Sample; weight: Node }> = [
    { sample: rock, weight: weights.rock },
    { sample: planar("soil"), weight: weights.soil },
    { sample: planar("grass"), weight: weights.grass },
    { sample: planar("snow"), weight: weights.snow },
    { sample: planar("sand"), weight: weights.sand },
  ];

  // Height blend: each layer's weight lifted by its own relief; only those within the blend depth
  // of the tallest survive, renormalized.
  const active = layers.map(({ weight }) => weight.greaterThan(LAYER_MIN_WEIGHT).select(1, 0));
  const lifted = layers.map(({ sample: s, weight }, index) =>
    weight.add(s.fields.z.sub(0.5).mul(HEIGHT_BLEND_STRENGTH).mul(active[index]))
  );
  const tallest = lifted.reduce((a, b) => max(a, b));
  const kept = lifted.map((value, index) =>
    max(value.sub(tallest).add(HEIGHT_BLEND_DEPTH), 0).mul(active[index])
  );
  const keptTotal = kept.reduce((a, b) => a.add(b)).max(0.0001);
  const blend = (pick: (s: Sample) => Node) =>
    layers.reduce((sum: Node, layer, index) => {
      const term = pick(layer.sample).mul(kept[index]!.div(keptTotal));

      return sum === null ? term : sum.add(term);
    }, null);

  const color = blend((s) => s.color).mul(tint.rgb.mul(tintRange)).mul(brightness).toVar();

  return {
    // The surfaces' AO covers their own relief; the landform's (valleys, gullies) multiplies in.
    ambientOcclusion: blend((s) => s.fields.x).mul(textureNode(skyVisibility, featureUv).r),
    color,
    normalWorld: normalize(blend((s) => s.normal)),
    roughness: blend((s) => s.fields.y),
  };
}
