import { describe, expect, it } from "vitest";

import {
  generateTerrainMaps,
  ISLAND_FLOOR_HEIGHT,
  islandHeight,
  islandMask,
  noised,
  pickTerrainSamplingParams,
  sampleTerrainPoint,
} from "@/scenarios/terrain/erosion";
import {
  createDefaultTerrainParams,
  resolveTerrainParams,
} from "@/scenarios/terrain/params";

describe("advanced terrain erosion", () => {
  it("matches finite differences with its analytic noise derivatives", () => {
    const epsilon = 1e-5;

    for (const [x, y] of [
      [0.17, 0.83],
      [2.45, -1.31],
      [-4.2, 7.77],
    ]) {
      const sample = noised(x, y);
      const derivativeX =
        (noised(x + epsilon, y).value - noised(x - epsilon, y).value) / (2 * epsilon);
      const derivativeY =
        (noised(x, y + epsilon).value - noised(x, y - epsilon).value) / (2 * epsilon);

      expect(sample.dx).toBeCloseTo(derivativeX, 4);
      expect(sample.dy).toBeCloseTo(derivativeY, 4);
    }
  });

  it("is deterministic and keeps packed feature channels in their source ranges", () => {
    // Fixed sampling params (not the defaults), so the pinned ridge value below guards the
    // algorithm rather than whatever the defaults are tuned to.
    const params = pickTerrainSamplingParams({
      ...createDefaultTerrainParams(),
      creaseRounding: 0,
      erosionDetail: 1.5,
      erosionOctaves: 5,
      erosionScale: 0.08,
      erosionStrength: 0.22,
      frequency: 3,
      gain: 0.1,
      gullyWeight: 0.5,
      octaves: 3,
      ridgeRounding: 0.1,
      seed: 1337,
    });
    const first = sampleTerrainPoint(0.37, 0.61, params);
    const second = sampleTerrainPoint(0.37, 0.61, params);

    expect(second).toEqual(first);
    expect(Object.values(first).every(Number.isFinite)).toBe(true);
    expect(first.erosion).toBeGreaterThanOrEqual(-1);
    expect(first.erosion).toBeLessThanOrEqual(1);
    expect(first.ridgeMap).toBeGreaterThanOrEqual(0);
    expect(first.ridgeMap).toBeLessThanOrEqual(1);
    expect(first.ridgeMap).toBeCloseTo(0.764008259, 8);
    expect(first.trees).toBeGreaterThanOrEqual(-1);
    expect(first.trees).toBeLessThanOrEqual(1);
  });

  it("handles zero erosion strength without NaNs", () => {
    const params = pickTerrainSamplingParams({
      ...createDefaultTerrainParams(),
      erosionStrength: 0,
    });
    const sample = sampleTerrainPoint(0.5, 0.5, params);

    expect(Object.values(sample).every(Number.isFinite)).toBe(true);
    expect(sample.erosion).toBe(0);
  });

  it("changes the sampled domain deterministically with Seed", () => {
    const defaults = createDefaultTerrainParams();
    const first = sampleTerrainPoint(0.25, 0.75, pickTerrainSamplingParams(defaults));
    const shifted = sampleTerrainPoint(
      0.25,
      0.75,
      pickTerrainSamplingParams({ ...defaults, seed: defaults.seed + 1 })
    );

    expect(shifted.height).not.toBeCloseTo(first.height, 5);
  });

  it("generates aligned map channels", () => {
    const maps = generateTerrainMaps(
      pickTerrainSamplingParams(createDefaultTerrainParams()),
      5
    );

    expect(maps.resolution).toBe(5);
    expect(maps.height).toHaveLength(25);
    expect(maps.erosion).toHaveLength(25);
    expect(maps.ridgeMap).toHaveLength(25);
    expect(maps.trees).toHaveLength(25);
    expect(maps.breakup).toHaveLength(25);
  });
});

describe("terrain parameter migration", () => {
  it("merges partial legacy records and drops obsolete colour and flat-height fields", () => {
    const resolved = resolveTerrainParams({
      colorHigh: "#ffffff",
      colorLow: "#000000",
      extent: 1800,
      height: 400,
      seed: 42,
    });

    expect(resolved.extent).toBe(1800);
    expect(resolved.seed).toBe(42);
    expect(resolved.erosionStrength).toBe(createDefaultTerrainParams().erosionStrength);
    expect(resolved).not.toHaveProperty("colorHigh");
    expect(resolved).not.toHaveProperty("colorLow");
    expect(resolved).not.toHaveProperty("height");
    expect(resolved.reliefHeight).toBe(createDefaultTerrainParams().reliefHeight);
  });

  it("rejects non-finite persisted values", () => {
    const defaults = createDefaultTerrainParams();
    const resolved = resolveTerrainParams({
      reliefHeight: Number.NaN,
      seed: Number.POSITIVE_INFINITY,
    });

    expect(resolved.reliefHeight).toBe(defaults.reliefHeight);
    expect(resolved.seed).toBe(defaults.seed);
  });
});

describe("island shaping", () => {
  it("keeps the centre as land and sinks the map's rim to the sea floor", () => {
    // The whole border is sea, not just the corners.
    for (let t = 0; t <= 1; t += 0.125) {
      expect(islandMask(t, 0, 1337)).toBe(0);
      expect(islandMask(0, t, 1337)).toBe(0);
    }

    expect(islandMask(0.5, 0.5, 1337)).toBe(1);

    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      expect(islandMask(u, v, 1337)).toBe(0);
      expect(islandHeight(0.5, u, v, 1337)).toBe(ISLAND_FLOOR_HEIGHT);
    }

    expect(islandHeight(0.47, 0.5, 0.5, 1337)).toBe(0.47);
  });

  it("leaves most of the map as land", () => {
    let land = 0;

    for (let row = 0; row < 32; row += 1) {
      for (let column = 0; column < 32; column += 1) {
        land += islandMask((column + 0.5) / 32, (row + 0.5) / 32, 1337) > 0.5 ? 1 : 0;
      }
    }

    expect(land / 1024).toBeGreaterThan(0.45);
  });

  it("winds the coastline with the seed instead of tracing a circle", () => {
    // Same distance from the centre in different directions: the coast noise moves the mask.
    const around = Array.from({ length: 16 }, (_, index) => {
      const angle = (index / 16) * Math.PI * 2;

      return islandMask(0.5 + Math.cos(angle) * 0.4, 0.5 + Math.sin(angle) * 0.4, 1337);
    });

    expect(Math.max(...around) - Math.min(...around)).toBeGreaterThan(0.2);
    expect(islandMask(0.9, 0.5, 1337)).not.toBe(islandMask(0.9, 0.5, 42));
  });
});
