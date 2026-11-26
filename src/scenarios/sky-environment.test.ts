import { describe, expect, it } from "vitest";

import {
  createDefaultSkyboxMoonParams,
  createDefaultSpotParams,
  createDefaultSunParams,
  type SkyboxManifestLayer,
  type SkyboxManifestV2,
} from "@/runtime";
import { findSkyLightReference, summarizeEquirect } from "./sky-environment";
import { skyLightLevel } from "./scene-environment";

function manifestWith(nodes: SkyboxManifestLayer[]): SkyboxManifestV2 {
  return {
    composition: { mode: "alpha-over", order: "bottom-to-top" },
    nodes,
    version: 2,
  };
}

function moonLayer(
  id: string,
  centerDirection: [number, number, number],
  enabled = true
): SkyboxManifestLayer {
  return {
    blendMode: "normal",
    enabled,
    id,
    name: `Moon ${id}`,
    opacity: 100,
    params: createDefaultSkyboxMoonParams(centerDirection),
    type: "moon",
  };
}

function spotLayer(id: string): SkyboxManifestLayer {
  return {
    blendMode: "normal",
    enabled: true,
    id,
    name: `Spot ${id}`,
    opacity: 100,
    params: createDefaultSpotParams(),
    type: "spot",
  };
}

function sunLayer(
  id: string,
  centerDirection: [number, number, number],
  enabled = true
): SkyboxManifestLayer {
  return {
    blendMode: "normal",
    enabled,
    id,
    name: `Sun ${id}`,
    opacity: 100,
    params: { ...createDefaultSunParams(), centerDirection },
    type: "sun",
  };
}

describe("findSkyLightReference", () => {
  it("returns only the first enabled Sun or Moon in layer order", () => {
    const moonFirst = findSkyLightReference(
      manifestWith([moonLayer("moon-first", [0, 3, -4]), sunLayer("sun-second", [1, 0, 0])])
    );
    const sunFirst = findSkyLightReference(
      manifestWith([sunLayer("sun-first", [3, 4, 0]), moonLayer("moon-second", [0, 1, 0])])
    );

    expect(moonFirst).toMatchObject({
      id: "moon-first",
      name: "Moon moon-first",
      type: "moon",
    });
    expect(moonFirst?.direction.x).toBeCloseTo(0);
    expect(moonFirst?.direction.y).toBeCloseTo(0.6);
    expect(moonFirst?.direction.z).toBeCloseTo(-0.8);
    expect(sunFirst).toMatchObject({
      id: "sun-first",
      name: "Sun sun-first",
      type: "sun",
    });
    expect(sunFirst?.direction.x).toBeCloseTo(0.6);
    expect(sunFirst?.direction.y).toBeCloseTo(0.8);
    expect(sunFirst?.direction.z).toBeCloseTo(0);
  });

  it("skips spots and disabled celestial layers", () => {
    const reference = findSkyLightReference(
      manifestWith([
        spotLayer("bright-spot"),
        moonLayer("disabled-moon", [0, 1, 0], false),
        sunLayer("enabled-sun", [1, 0, 0]),
      ])
    );

    expect(reference).toMatchObject({ id: "enabled-sun", type: "sun" });
  });

  it("returns null when the sky has no Sun or Moon reference", () => {
    expect(findSkyLightReference(manifestWith([spotLayer("spot-only")]))).toBeNull();
  });
});

// An equirect (row 0 = zenith) with one colour above the horizon and another below.
function splitEquirect(width: number, height: number, above: number[], below: number[]) {
  const pixels = new Float32Array(width * height * 4);

  for (let row = 0; row < height; row += 1) {
    const color = row < height / 2 ? above : below;

    for (let column = 0; column < width; column += 1) {
      pixels.set([...color, 1], (row * width + column) * 4);
    }
  }

  return pixels;
}

describe("summarizeEquirect", () => {
  it("averages the upper and lower hemispheres separately", () => {
    const summary = summarizeEquirect(splitEquirect(64, 32, [0.2, 0.4, 0.8], [0.05, 0.03, 0.01]), 64, 32);

    expect(summary.sky.r).toBeCloseTo(0.2, 5);
    expect(summary.sky.g).toBeCloseTo(0.4, 5);
    expect(summary.sky.b).toBeCloseTo(0.8, 5);
    expect(summary.ground.r).toBeCloseTo(0.05, 5);
    expect(summary.brightness).toBeCloseTo(0.2126 * 0.2 + 0.7152 * 0.4 + 0.0722 * 0.8, 5);
  });

  it("weights texels near the zenith over those near the horizon", () => {
    const width = 8;
    const height = 64;
    const pixels = new Float32Array(width * height * 4);

    // Bright near the zenith, dark near the horizon.
    for (let row = 0; row < height / 2; row += 1) {
      const value = row < height / 4 ? 1 : 0;

      for (let column = 0; column < width; column += 1) {
        pixels.set([value, value, value, 1], (row * width + column) * 4);
      }
    }

    // Cosine-weighted, the 0–45° cap carries half of what a level surface receives from above;
    // a plain solid-angle mean would give it only 1 - cos 45° ≈ 0.29.
    expect(summarizeEquirect(pixels, width, height).sky.r).toBeCloseTo(0.5, 2);
  });

  it("ignores non-finite and negative texels", () => {
    const pixels = splitEquirect(16, 8, [Number.NaN, -1, 0.5], [0, 0, 0]);

    const summary = summarizeEquirect(pixels, 16, 8);

    expect(summary.sky.r).toBe(0);
    expect(summary.sky.g).toBe(0);
    expect(summary.sky.b).toBeCloseTo(0.5, 5);
  });
});

describe("skyLightLevel", () => {
  it("is 1 until a sky has been measured, and for daylight and brighter skies", () => {
    expect(skyLightLevel(null)).toBe(1);
    expect(skyLightLevel(summarizeEquirect(splitEquirect(8, 4, [0.3, 0.3, 0.3], [0, 0, 0]), 8, 4))).toBe(1);
  });

  it("dims a night sky to a readable fraction rather than in proportion", () => {
    const night = summarizeEquirect(splitEquirect(8, 4, [0.0048, 0.0048, 0.0048], [0, 0, 0]), 8, 4);
    const level = skyLightLevel(night);

    expect(level).toBeGreaterThan(night.brightness / 0.15);
    expect(level).toBeCloseTo(Math.sqrt(0.0048 / 0.15), 5);
  });
});
