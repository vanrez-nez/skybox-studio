// A still of the live viewport, for tools outside the scene component (e.g. catalog preset
// authoring). The scene registers how to render one; callers only ask for a size.

/** Renders the current view into an image of exactly `width` × `height` pixels. */
export type ViewportCapture = (width: number, height: number) => Promise<Blob>;

let registered: ViewportCapture | null = null;

/** Called by the scene while it is mounted; the returned function unregisters it. */
export function registerViewportCapture(capture: ViewportCapture): () => void {
  registered = capture;

  return () => {
    if (registered === capture) {
      registered = null;
    }
  };
}

export function captureViewport(width: number, height: number): Promise<Blob> {
  if (!registered) {
    return Promise.reject(new Error("The viewport is not ready to capture."));
  }

  return registered(width, height);
}
