/*
 * How much of the sky each point of the heightfield sees: terrain-scale ambient occlusion.
 *
 * The surfaces' own AO only covers their texture-scale relief (pebbles, crevices); without this, the
 * floor of a deep valley receives as much sky light as an open ridge, which flattens the landform
 * and makes every shaded slope glow evenly. Horizon-based: for each texel, a set of directions is
 * marched outward and the highest horizon in each kept. The surface's own slope in that direction is
 * subtracted (the material's lighting already turns a tilted surface away from part of the sky), so
 * only surrounding terrain rising above the local tangent plane occludes. A horizon raised by angle
 * h removes cos²-weighted sky below it, leaving cos²(h) of a level receiver's irradiance.
 */

import type { TerrainMaps } from "@/scenarios/terrain/erosion";

/** Directions marched per texel. */
const DIRECTIONS = 16;
/** First step and growth per step, in texels: dense near the texel, sparse far out. */
const FIRST_STEP = 1;
const STEP_GROWTH = 1.35;
/** Farthest horizon considered, as a fraction of the map's width. */
const MAX_REACH = 0.25;

function sampleBilinear(values: Float32Array, resolution: number, x: number, y: number): number {
  const cx = Math.min(resolution - 1, Math.max(0, x));
  const cy = Math.min(resolution - 1, Math.max(0, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(x0 + 1, resolution - 1);
  const y1 = Math.min(y0 + 1, resolution - 1);
  const tx = cx - x0;
  const ty = cy - y0;
  const top = values[y0 * resolution + x0]! * (1 - tx) + values[y0 * resolution + x1]! * tx;
  const bottom = values[y1 * resolution + x0]! * (1 - tx) + values[y1 * resolution + x1]! * tx;

  return top * (1 - ty) + bottom * ty;
}

/**
 * Sky visibility per texel, 0 (fully enclosed) to 1 (open sky), as 8-bit values in the feature
 * maps' layout (rows flipped, see generateTerrainSurfaceMaps). `slopeScale` is world vertical units
 * per world horizontal unit, as for the surface classification.
 */
export function generateSkyVisibilityMap(maps: TerrainMaps, slopeScale = 1): Uint8Array {
  const { height, resolution } = maps;
  const output = new Uint8Array(resolution * resolution * 4);
  // Normalized height difference per texel of distance → tangent of the elevation angle.
  const rise = (resolution - 1) * slopeScale;
  const maxReach = resolution * MAX_REACH;
  const steps: number[] = [];

  for (let distance = FIRST_STEP; distance <= maxReach; distance *= STEP_GROWTH) {
    steps.push(distance);
  }

  const directions = Array.from({ length: DIRECTIONS }, (_, index) => {
    const angle = (index / DIRECTIONS) * Math.PI * 2;

    return [Math.cos(angle), Math.sin(angle)] as const;
  });

  for (let row = 0; row < resolution; row += 1) {
    const destinationRow = resolution - row - 1;

    for (let column = 0; column < resolution; column += 1) {
      const origin = height[row * resolution + column]!;
      // Central-difference gradient: the local tangent plane the horizon is measured above.
      const left = height[row * resolution + Math.max(column - 1, 0)]!;
      const right = height[row * resolution + Math.min(column + 1, resolution - 1)]!;
      const up = height[Math.max(row - 1, 0) * resolution + column]!;
      const down = height[Math.min(row + 1, resolution - 1) * resolution + column]!;
      const gradientX = ((right - left) / 2) * rise;
      const gradientY = ((down - up) / 2) * rise;
      let visible = 0;

      for (const [dx, dy] of directions) {
        let horizon = -Infinity;

        for (const distance of steps) {
          const tangent =
            ((sampleBilinear(height, resolution, column + dx * distance, row + dy * distance) -
              origin) *
              rise) /
            distance;

          if (tangent > horizon) {
            horizon = tangent;
          }
        }

        // Elevation of the horizon above the tangent plane in this direction.
        const elevation = Math.atan(horizon) - Math.atan(gradientX * dx + gradientY * dy);
        const cosine = elevation > 0 ? Math.cos(elevation) : 1;

        visible += cosine * cosine;
      }

      const destination = (destinationRow * resolution + column) * 4;
      const value = Math.round((visible / DIRECTIONS) * 255);

      output[destination] = value;
      output[destination + 1] = value;
      output[destination + 2] = value;
      output[destination + 3] = 255;
    }
  }

  return output;
}
