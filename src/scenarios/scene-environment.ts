import * as THREE from "three/webgpu";
import {
  cameraPosition,
  float,
  fog,
  max,
  pmremTexture,
  positionWorld,
  rangeFogFactor,
  uniform,
  vec3,
} from "three/tsl";

import type { SceneParams } from "@/scenarios/scene-params";
import { SKY_ENVIRONMENT_ROTATION, type SkySummary } from "@/scenarios/sky-environment";

const SUN_DISTANCE = 1200;
// Sky-matched fog reads the sky above the horizon for directions below it: the air between the
// camera and the ground glows with the horizon sky, not with whatever the sky has underneath. The
// floor (~3.4°) also keeps the blur lobe below from reaching across the horizon into that
// under-horizon sky, which turned distant terrain grey against a pale horizon.
const FOG_MIN_VIEW_ELEVATION = 0.06;
// Lightly prefiltered sky for the fog colour: distant terrain takes on the sky's tone without the
// clouds' detail printed onto it.
const FOG_SKY_ROUGHNESS = 0.2;
// Brightness (luminance of the mean upper-hemisphere radiance) of a daytime sky; a daytime clouds
// sky measures about 0.17 and a moonlit one about 0.005. At or above it the sky light level is 1.
const DAYLIGHT_SKY_BRIGHTNESS = 0.15;

/**
 * How brightly the sky lights the scene, 0..1, from its brightness relative to daylight. The square
 * root is a partial exposure adaptation, as a camera would apply: a moonlit sky (~3% of daylight)
 * lights the scene at ~17%, dim and blue but still readable, rather than practically black.
 */
export function skyLightLevel(summary: SkySummary | null): number {
  return summary ? Math.min(Math.sqrt(Math.max(summary.brightness, 0) / DAYLIGHT_SKY_BRIGHTNESS), 1) : 1;
}

type KeyLight = {
  color: THREE.Color;
  direction: THREE.Vector3;
  /** True when the light follows a Sun/Moon layer, so its strength follows the sky too. */
  linked: boolean;
};

type SkyFog = {
  node: ReturnType<typeof fog>;
  texture: ReturnType<typeof pmremTexture>;
};

// Owns everything a scenario needs to be lit: the sun, the ambient hemisphere term and fog. Shared
// across scenarios so the Preview sidebar shows one "Scene" section regardless of which is active.
//
// Only attached while Preview is active — attach()/detach() fully restore the Editor's look, which
// matters because the skybox is authored in display space and must render identically in both views.
//
// Deliberately does NOT touch renderer.toneMapping. ACES would be nicer for the lit terrain's
// highlights, but `material.toneMapped = false` is not honoured on the skybox's NodeMaterial under
// the WebGPU backend, so enabling it visibly shifts the authored sky (bright saturated colours
// desaturate). Preserving the sky wins — this is a sky previewer. Light intensities are tuned to
// stay in range without a filmic curve instead.
//
// Preview follows the sky: the env map lights the terrain, and by default the fog colour, the
// ambient hemisphere colours and the linked key light's strength are all measured from the same
// bake (see SkySummary), so a night or dusk sky lights the scene as one.
export class SceneEnvironment {
  readonly root = new THREE.Group();
  /**
   * skyLightLevel() of the current sky, as a uniform for scenario materials: any light a scenario
   * adds on its own (e.g. terrain's readability floor) scales with it so it never outshines the sky.
   */
  readonly skyLightLevel: THREE.UniformNode<"float", number> = uniform(1);

  #scene: THREE.Scene;
  #renderer: THREE.WebGPURenderer;
  #sun = new THREE.DirectionalLight(0xffffff, 1);
  #ambient = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  #fog = new THREE.Fog(0x000000, 1, 1000);
  #fogNear = uniform(350);
  #fogFar = uniform(1150);
  // Built on the first env map so the PMREM binding is real from its first compile; later bakes
  // swap the texture in place.
  #skyFog: SkyFog | null = null;
  #attached = false;
  #environment: THREE.Texture | null = null;
  #summary: SkySummary | null = null;
  #params: SceneParams | null = null;
  #keyLight: KeyLight | null = null;
  #previousShadowMapEnabled = false;

  constructor(scene: THREE.Scene, renderer: THREE.WebGPURenderer) {
    this.#scene = scene;
    this.#renderer = renderer;
    this.#sun.castShadow = true;
    this.#sun.shadow.mapSize.set(2048, 2048);
    this.#sun.shadow.bias = -0.00015;
    this.#sun.shadow.normalBias = 0.5;

    const shadowCamera = this.#sun.shadow.camera;

    shadowCamera.left = -1600;
    shadowCamera.right = 1600;
    shadowCamera.top = 1600;
    shadowCamera.bottom = -1600;
    shadowCamera.near = 1;
    shadowCamera.far = 4000;
    shadowCamera.updateProjectionMatrix();
    this.root.add(this.#sun);
    this.root.add(this.#sun.target);
    this.root.add(this.#ambient);
  }

  attach(): void {
    if (this.#attached) {
      return;
    }

    this.#attached = true;
    this.#previousShadowMapEnabled = this.#renderer.shadowMap.enabled;
    this.#renderer.shadowMap.enabled = true;
    this.#scene.add(this.root);
    this.#scene.environment = this.#environment;
    this.#scene.environmentRotation.copy(SKY_ENVIRONMENT_ROTATION);
    this.#applyFog();
  }

  detach(): void {
    if (!this.#attached) {
      return;
    }

    this.#attached = false;
    this.#renderer.shadowMap.enabled = this.#previousShadowMapEnabled;
    this.#scene.remove(this.root);
    this.#scene.fog = null;
    this.#scene.fogNode = null;
    this.#scene.environment = null;
    this.#scene.environmentRotation.set(0, 0, 0);
  }

  // The baked sky, as an already-prefiltered PMREM texture, plus what the lights measure from it.
  // Held even while detached so switching back to Preview doesn't need a rebake.
  setEnvironment(environment: THREE.Texture | null, summary: SkySummary | null = null): void {
    this.#environment = environment;
    this.#summary = summary;
    this.skyLightLevel.value = skyLightLevel(summary);

    if (environment) {
      if (this.#skyFog) {
        this.#skyFog.texture.value = environment;
      } else {
        const view = positionWorld.sub(cameraPosition).normalize();
        const direction = vec3(view.x, max(view.y, FOG_MIN_VIEW_ELEVATION), view.z).normalize();
        const texture = pmremTexture(environment, direction, float(FOG_SKY_ROUGHNESS));

        this.#skyFog = {
          node: fog(texture.rgb, rangeFogFactor(this.#fogNear, this.#fogFar)),
          texture,
        };
      }
    }

    if (this.#attached) {
      this.#scene.environment = environment;
    }

    this.#applyLights();
    this.#applyFog();
  }

  apply(params: SceneParams, keyLight: KeyLight): void {
    this.#params = params;
    this.#keyLight = keyLight;
    this.#applyLights();
    this.#applyFog();
  }

  #applyLights(): void {
    const params = this.#params;
    const keyLight = this.#keyLight;

    if (!params || !keyLight) {
      return;
    }

    const summary = this.#summary;

    this.#sun.color.copy(keyLight.color);
    this.#sun.intensity =
      params.sun.intensity * (keyLight.linked ? skyLightLevel(summary) : 1);
    // `direction` points FROM the sun, so the light sits along it and targets the origin.
    this.#sun.position.copy(keyLight.direction).multiplyScalar(SUN_DISTANCE);
    this.#sun.target.position.set(0, 0, 0);
    this.#sun.target.updateMatrixWorld();

    if (params.ambient.matchSky && summary) {
      this.#ambient.color.copy(summary.sky);
      this.#ambient.groundColor.copy(summary.ground);
    } else {
      this.#ambient.color.set(params.ambient.skyColor);
      this.#ambient.groundColor.set(params.ambient.groundColor);
    }

    this.#ambient.intensity = params.ambient.intensity;

    if (this.#attached) {
      this.#scene.environmentIntensity = params.ambient.environmentIntensity;
    }
  }

  #applyFog(): void {
    const params = this.#params;

    if (!this.#attached || !params) {
      return;
    }

    if (!params.fog.enabled) {
      this.#scene.fog = null;
      this.#scene.fogNode = null;
      return;
    }

    // Guard against far <= near, which makes three emit NaN fog factors.
    const far = Math.max(params.fog.far, params.fog.near + 1);

    if (params.fog.matchSky && this.#skyFog) {
      this.#fogNear.value = params.fog.near;
      this.#fogFar.value = far;
      this.#scene.fog = null;
      this.#scene.fogNode = this.#skyFog.node;
      return;
    }

    this.#fog.color.set(params.fog.color);
    this.#fog.near = params.fog.near;
    this.#fog.far = far;
    this.#scene.fogNode = null;
    this.#scene.fog = this.#fog;
  }

  dispose(): void {
    this.detach();
    this.#sun.dispose();
    this.#ambient.dispose();
  }
}

// Converts azimuth/elevation in degrees to the unit direction the light comes FROM. Azimuth is
// measured from -Z (the camera's default forward) toward +X, matching how spot layers are authored.
export function sunDirectionFromAngles(azimuthDegrees: number, elevationDegrees: number) {
  const azimuth = THREE.MathUtils.degToRad(azimuthDegrees);
  const elevation = THREE.MathUtils.degToRad(elevationDegrees);
  const horizontal = Math.cos(elevation);

  return new THREE.Vector3(
    horizontal * Math.sin(azimuth),
    Math.sin(elevation),
    -horizontal * Math.cos(azimuth)
  ).normalize();
}
