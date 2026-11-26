import type { GradientStop } from "@/effects/layers/primitives";

export type GradientMode = "linear";

export type GradientState = {
  mode: GradientMode;
  rotation: number;
  selectedStopId: string;
  stops: GradientStop[];
};

// Rotation 0 runs the stops from straight down (0) through the horizon (50) to the zenith (100):
// a pale horizon blue that deepens toward the zenith, held flat below the horizon.
const defaultGradientStops: GradientStop[] = [
  { id: "start", color: "#8cc4f2", location: 50, midpoint: 50, opacity: 100 },
  { id: "end", color: "#1450a8", location: 100, midpoint: 50, opacity: 100 },
];

export function createDefaultGradientState(): GradientState {
  return {
    mode: "linear",
    rotation: 0,
    selectedStopId: "start",
    stops: defaultGradientStops.map((stop) => ({ ...stop })),
  };
}

export function cloneGradientState(gradient: GradientState): GradientState {
  return {
    ...gradient,
    stops: gradient.stops.map((stop) => ({
      ...stop,
      midpoint: stop.midpoint ?? 50,
    })),
  };
}
