import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";

import { CATALOG_PREVIEW_SIZE, catalogPreviewCamera } from "@/catalog/preview-capture";

const ASPECT = CATALOG_PREVIEW_SIZE.width / CATALOG_PREVIEW_SIZE.height;
const EYE = new THREE.Vector3(0, 0, 0);

/** Screen height (0 bottom, 1 top) of a far point straight ahead, on the horizon. */
function horizonHeight(camera: THREE.PerspectiveCamera): number {
  const forward = camera.getWorldDirection(new THREE.Vector3());
  const level = new THREE.Vector3(forward.x, 0, forward.z).normalize().multiplyScalar(1000);

  return level.project(camera).y * 0.5 + 0.5;
}

describe("catalogPreviewCamera", () => {
  it("puts the horizon a third of the way up whatever the light's elevation", () => {
    for (const elevation of [0.05, 0.4, 0.9]) {
      const light = new THREE.Vector3(1, elevation, 0.3).normalize();

      expect(horizonHeight(catalogPreviewCamera(EYE, ASPECT, light, 0.1, 5000))).toBeCloseTo(1 / 3, 5);
    }
  });

  it("faces the key light's heading", () => {
    const camera = catalogPreviewCamera(EYE, ASPECT, new THREE.Vector3(1, 0.5, 0), 0.1, 5000);
    const forward = camera.getWorldDirection(new THREE.Vector3());

    expect(forward.x).toBeGreaterThan(0.9);
    expect(Math.abs(forward.z)).toBeLessThan(1e-6);
  });

  it("falls back to the default heading without a light or with one overhead", () => {
    for (const light of [null, new THREE.Vector3(0, 1, 0)]) {
      const forward = catalogPreviewCamera(EYE, ASPECT, light, 0.1, 5000).getWorldDirection(
        new THREE.Vector3()
      );

      expect(forward.z).toBeLessThan(-0.9);
    }
  });

  it("spans a fixed horizontal field of view", () => {
    const camera = catalogPreviewCamera(EYE, ASPECT, null, 0.1, 5000);
    const halfWidth = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect;

    expect(THREE.MathUtils.radToDeg(2 * Math.atan(halfWidth))).toBeCloseTo(70, 6);
  });
});
