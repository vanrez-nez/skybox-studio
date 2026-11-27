import * as THREE from "three/webgpu";
import {
  cameraPosition,
  float,
  mix,
  mx_noise_vec3,
  normalize,
  positionLocal,
  positionWorld,
  smoothstep,
  transformNormalToView,
  uniform,
  vec3,
} from "three/tsl";

import { SKY_ENVIRONMENT_ROTATION } from "@/scenarios/sky-environment";

// The open sea around the island, reaching the horizon. Its look comes from the sky: it is a
// dielectric (Fresnel from three's PBR) reflecting the baked sky env map at full strength, so at
// grazing angles it turns into the horizon sky and the two meet without a seam, and a moon or sun
// lays its glitter path across the small wave normals.

/** Radius of the sea disc; it only has to reach the horizon. */
export const SEA_RADIUS = 30000;
// A flat disc 80 m below the eye ends ~0.15° under the horizon, a sliver of under-horizon sky. Its
// outer band curves up to eye level instead, so the sea closes exactly on the horizon line.
const RIM_LIFT_START = SEA_RADIUS * 0.6;
// Deep-water body colour (linear), what shows straight down where the reflection is weakest.
const SEA_COLOR = new THREE.Color().setRGB(0.004, 0.012, 0.016, THREE.LinearSRGBColorSpace);
// Calm-sea micro roughness near the eye, and the roughness distant water reaches: waves too small
// to resolve there still widen the sun/moon highlight into a glitter path instead of aliasing.
// Kept low: near the horizon a wider reflection lobe reaches across it into the darker
// under-horizon sky and greys the far sea.
const NEAR_ROUGHNESS = 0.05;
const FAR_ROUGHNESS = 0.1;
// Wave slopes: a broad swell and a finer chop, in world metres. Faded out with distance, where the
// rougher surface takes over their job.
const SWELL_FREQUENCY = 0.012;
const SWELL_SLOPE = 0.05;
const CHOP_FREQUENCY = 0.09;
const CHOP_SLOPE = 0.025;
const WAVE_FADE_START = 250;
const WAVE_FADE_END = 6000;

export type Sea = {
  mesh: THREE.Mesh;
  /** World Y of the water surface. */
  setLevel: (y: number) => void;
  /** The baked sky (prefiltered PMREM) the water reflects; null keeps the last one. */
  setEnvironment: (environment: THREE.Texture | null) => void;
  dispose: () => void;
};

export function createSea(): Sea {
  // Concentric rings (not a fan) so the rim lift has vertices to bend.
  const geometry = new THREE.RingGeometry(0, SEA_RADIUS, 128, 24);

  geometry.rotateX(-Math.PI / 2);

  // Height of the eye above the water: the rim rises by this much to meet the horizon.
  const rimLift = uniform(0);

  const material = new THREE.MeshStandardNodeMaterial({
    color: SEA_COLOR,
    metalness: 0,
  });
  const distance = positionWorld.sub(cameraPosition).length();
  const nearness = float(1).sub(smoothstep(WAVE_FADE_START, WAVE_FADE_END, distance));
  const position = positionWorld.xz;
  const swell = mx_noise_vec3(vec3(position.mul(SWELL_FREQUENCY), 0)).xy.mul(SWELL_SLOPE);
  const chop = mx_noise_vec3(vec3(position.mul(CHOP_FREQUENCY), 3.7)).xy.mul(CHOP_SLOPE);
  const slope = swell.add(chop).mul(nearness);

  material.normalNode = transformNormalToView(normalize(vec3(slope.x, 1, slope.y)));
  material.positionNode = positionLocal.add(
    vec3(0, rimLift.mul(smoothstep(RIM_LIFT_START, SEA_RADIUS, positionLocal.xz.length())), 0)
  );
  // No fog: seen at grazing angles the water already turns into the reflected horizon sky, which is
  // what distant sea looks like. Fogging it painted the whole sea one flat horizon colour.
  material.fog = false;
  material.roughnessNode = mix(float(FAR_ROUGHNESS), float(NEAR_ROUGHNESS), nearness);
  // Reflect the sky as it is, not scaled by the scene's "Sky lighting" (which dims terrain IBL).
  material.envMapIntensity = 1;
  material.envMapRotation.copy(SKY_ENVIRONMENT_ROTATION);

  const mesh = new THREE.Mesh(geometry, material);

  mesh.name = "Sea";
  mesh.receiveShadow = true;

  return {
    mesh,
    setLevel: (y) => {
      mesh.position.y = y;
      // The eye is at world Y 0.
      rimLift.value = Math.max(-y, 0);
    },
    setEnvironment: (environment) => {
      if (!environment || material.envMap === environment) {
        return;
      }

      // The env lookup is only built when the material has an env map at compile time, so the
      // first one needs a recompile; later bakes swap a same-size texture in place.
      const first = material.envMap === null;

      material.envMap = environment;

      if (first) {
        material.needsUpdate = true;
      }
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
