import { describe, expect, it } from "vitest";

import type { TerrainMaps } from "@/scenarios/terrain/erosion";
import { generateSkyVisibilityMap } from "@/scenarios/terrain/sky-visibility";

function mapsFrom(resolution: number, heightAt: (x: number, y: number) => number): TerrainMaps {
  const height = new Float32Array(resolution * resolution);

  for (let y = 0; y < resolution; y += 1) {
    for (let x = 0; x < resolution; x += 1) {
      height[y * resolution + x] = heightAt(x / (resolution - 1), y / (resolution - 1));
    }
  }

  const empty = new Float32Array(resolution * resolution);

  return { breakup: empty, erosion: empty, height, resolution, ridgeMap: empty, trees: empty };
}

/** Visibility (0..1) at source texel (x, y); the output rows are flipped. */
function visibilityAt(output: Uint8Array, resolution: number, x: number, y: number) {
  return output[((resolution - 1 - y) * resolution + x) * 4]! / 255;
}

describe("generateSkyVisibilityMap", () => {
  it("sees the whole sky on flat ground", () => {
    const output = generateSkyVisibilityMap(mapsFrom(32, () => 0.5));

    expect(visibilityAt(output, 32, 16, 16)).toBe(1);
  });

  it("does not let a uniformly tilted surface occlude itself", () => {
    const output = generateSkyVisibilityMap(mapsFrom(64, (x) => 0.3 + x * 0.4));

    expect(visibilityAt(output, 64, 32, 32)).toBeGreaterThan(0.97);
  });

  it("darkens the floor of a valley below its open rim", () => {
    const resolution = 64;
    // A V valley along y, walls rising 45° at slopeScale 1.
    const output = generateSkyVisibilityMap(
      mapsFrom(resolution, (x) => Math.abs(x - 0.5))
    );
    const floor = visibilityAt(output, resolution, 32, 32);

    expect(floor).toBeLessThan(0.8);
    expect(floor).toBeGreaterThan(0.3);
  });
});
