import * as THREE from "three/webgpu";

// Catalog preview stills: every preset is shot the same way, so the strips in the catalog line up
// whatever the viewport happened to be showing. The scene registers how to render a still and when
// it has finished building (terrain generated, sky environment baked); the capture tool asks.

/** Size of a preview still: 21:8, wide enough for a high-density dialog row. */
export const CATALOG_PREVIEW_SIZE = { height: 512, width: 1344 } as const;
/** Horizontal field of view of a preview still. */
const PREVIEW_HORIZONTAL_FOV_DEGREES = 70;
/** Where the horizon sits, as a fraction of the still's height from the bottom. */
const PREVIEW_HORIZON_HEIGHT = 1 / 3;
/** Heading when the sky has no sun or moon to face (the camera's default forward). */
const DEFAULT_HEADING = new THREE.Vector3(0, 0, -1);

/**
 * The preview camera: at `eye`, facing the key light's azimuth (the sun or moon; the default
 * heading without one, or when it stands overhead), pitched so the horizon crosses the still at
 * PREVIEW_HORIZON_HEIGHT. `keyLightDirection` points from the scene toward the light.
 */
export function catalogPreviewCamera(
  eye: THREE.Vector3,
  aspect: number,
  keyLightDirection: THREE.Vector3 | null,
  near: number,
  far: number
): THREE.PerspectiveCamera {
  const halfHeight = Math.tan(THREE.MathUtils.degToRad(PREVIEW_HORIZONTAL_FOV_DEGREES) / 2) / aspect;
  const camera = new THREE.PerspectiveCamera(
    THREE.MathUtils.radToDeg(2 * Math.atan(halfHeight)),
    aspect,
    near,
    far
  );
  const heading = keyLightDirection
    ? new THREE.Vector3(keyLightDirection.x, 0, keyLightDirection.z)
    : new THREE.Vector3();

  if (heading.lengthSq() < 1e-6) {
    heading.copy(DEFAULT_HEADING);
  }

  heading.normalize();

  // A level direction projects (1 - 2h) of the half-height below centre once the camera pitches up
  // by atan((1 - 2h) · halfHeight).
  const pitch = Math.atan((1 - 2 * PREVIEW_HORIZON_HEIGHT) * halfHeight);
  const forward = heading.multiplyScalar(Math.cos(pitch)).setY(Math.sin(pitch));

  camera.position.copy(eye);
  camera.lookAt(eye.clone().add(forward));
  camera.updateMatrixWorld();

  return camera;
}

type PreviewCaptureHost = {
  /** Renders a `width` × `height` WebP still with the catalog framing. */
  capture: (width: number, height: number) => Promise<Blob>;
  /** True when the scene shows the current document and scenario in full. */
  isSettled: () => boolean;
};

let host: PreviewCaptureHost | null = null;

/** Called by the scene while it is mounted; the returned function unregisters it. */
export function registerPreviewCaptureHost(next: PreviewCaptureHost): () => void {
  host = next;

  return () => {
    if (host === next) {
      host = null;
    }
  };
}

export function isPreviewSettled(): boolean {
  return host?.isSettled() ?? false;
}

export function capturePreview(width: number, height: number): Promise<Blob> {
  if (!host) {
    return Promise.reject(new Error("The preview scene is not ready to capture."));
  }

  return host.capture(width, height);
}
