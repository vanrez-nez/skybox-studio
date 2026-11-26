import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useEffect,
  useRef,
} from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@tweakpad/ui/react";

import {
  ColorField,
  SliderField,
  type HistoryOptions,
} from "@/components/sidebar/fields";
import type { GradientStop } from "@/effects/layers/primitives";
import { cn } from "@/lib/utils";

// Linear gradient-stop editor shared by the Gradient and Spot panels. The track itself — stops,
// midpoint diamonds, double-click to add, arrow-key nudging — has no library equivalent and stays
// a custom surface; the controls around it (remove, color, location, opacity) are library fields.

const PERCENT_FORMAT: Intl.NumberFormatOptions = {
  maximumFractionDigits: 0,
  style: "unit",
  unit: "percent",
};

function sortStops(stops: GradientStop[]) {
  return [...stops].sort(
    (firstStop, secondStop) => firstStop.location - secondStop.location,
  );
}

function clampPercent(value: number) {
  return Math.min(100, Math.max(0, value));
}

function clampMidpoint(value: number) {
  return Math.min(99, Math.max(1, value));
}

function hexToRgb(color: string): [number, number, number] {
  const hexColor = color.replace("#", "");

  if (!/^[0-9a-fA-F]{6}$/.test(hexColor)) {
    return [255, 255, 255];
  }

  return [0, 2, 4].map((offset) =>
    Number.parseInt(hexColor.slice(offset, offset + 2), 16),
  ) as [number, number, number];
}

function rgbToHex(color: [number, number, number]) {
  return `#${color.map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;
}

function mix(firstValue: number, secondValue: number, amount: number) {
  return firstValue + (secondValue - firstValue) * amount;
}

function remapMidpoint(localT: number, midpoint: number) {
  if (localT <= midpoint) {
    return localT / Math.max(midpoint * 2, 0.00001);
  }

  return 0.5 + (localT - midpoint) / Math.max((1 - midpoint) * 2, 0.00001);
}

function gradientStopToCss(stop: GradientStop) {
  const [red, green, blue] = hexToRgb(stop.color);

  return `rgb(${red} ${green} ${blue} / ${clampPercent(stop.opacity)}%) ${stop.location}%`;
}

function getSegmentMidpointLocation(
  currentStop: GradientStop,
  nextStop: GradientStop,
) {
  const span = nextStop.location - currentStop.location;

  return (
    currentStop.location + span * (clampMidpoint(currentStop.midpoint) / 100)
  );
}

function getGradientBackground(stops: GradientStop[]) {
  const sortedStops = sortStops(stops);
  const entries = sortedStops.flatMap((stop, stopIndex) => {
    const nextStop = sortedStops[stopIndex + 1];

    return nextStop
      ? [
          gradientStopToCss(stop),
          `${getSegmentMidpointLocation(stop, nextStop)}%`,
        ]
      : [gradientStopToCss(stop)];
  });

  return `linear-gradient(90deg, ${entries.join(", ")})`;
}

function sampleStopColor(stops: GradientStop[], location: number) {
  const sortedStops = sortStops(stops);
  const firstStop = sortedStops[0];
  const lastStop = sortedStops[sortedStops.length - 1];

  if (!firstStop) {
    return "#ffffff";
  }

  if (location <= firstStop.location) {
    return firstStop.color;
  }

  if (lastStop && location >= lastStop.location) {
    return lastStop.color;
  }

  for (let stopIndex = 0; stopIndex < sortedStops.length - 1; stopIndex += 1) {
    const currentStop = sortedStops[stopIndex];
    const nextStop = sortedStops[stopIndex + 1];

    if (location < currentStop.location || location > nextStop.location) {
      continue;
    }

    const span = nextStop.location - currentStop.location;
    const localT = span <= 0 ? 0 : (location - currentStop.location) / span;
    const midpointT = remapMidpoint(
      localT,
      clampMidpoint(currentStop.midpoint) / 100,
    );
    const currentColor = hexToRgb(currentStop.color);
    const nextColor = hexToRgb(nextStop.color);

    return rgbToHex([
      mix(currentColor[0], nextColor[0], midpointT),
      mix(currentColor[1], nextColor[1], midpointT),
      mix(currentColor[2], nextColor[2], midpointT),
    ]);
  }

  return lastStop?.color ?? firstStop.color;
}

type DragListeners = {
  end: (event: globalThis.PointerEvent) => void;
  move: (event: globalThis.PointerEvent) => void;
};

export type GradientStopEditorProps = {
  /** Reads the stops straight from the store, so a midpoint drag follows the latest layout. */
  getLatestStops: () => GradientStop[];
  /** Names the handles and actions: "Gradient" → "Gradient stop 40%", "Remove selected gradient stop". */
  noun: string;
  onAddStop: (
    stop: Omit<GradientStop, "id" | "midpoint"> & { midpoint?: number },
  ) => void;
  onInteractionEnd: () => void;
  onInteractionStart: () => void;
  onRemoveStop: (id: string) => void;
  onSelectStop: (id: string) => void;
  onUpdateStop: (
    id: string,
    update: Partial<Omit<GradientStop, "id">>,
    options?: HistoryOptions,
  ) => void;
  selectedStopId: string | null | undefined;
  stops: GradientStop[];
};

export function GradientStopEditor({
  getLatestStops,
  noun,
  onAddStop,
  onInteractionEnd,
  onInteractionStart,
  onRemoveStop,
  onSelectStop,
  onUpdateStop,
  selectedStopId,
  stops,
}: GradientStopEditorProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const activeMidpointDragRef = useRef<{
    id: string;
    pointerId: number;
  } | null>(null);
  const activeStopDragRef = useRef<{ id: string; pointerId: number } | null>(
    null,
  );
  const midpointDragListenersRef = useRef<DragListeners | null>(null);
  const stopDragListenersRef = useRef<DragListeners | null>(null);
  const selectedStop =
    stops.find((stop) => stop.id === selectedStopId) ?? stops[0];
  const sortedStops = sortStops(stops);
  const canRemoveStop = stops.length > 2;
  const trackBackground = getGradientBackground(stops);
  const lowerNoun = noun.toLowerCase();

  const getLocationFromPointer = (clientX: number) => {
    const track = trackRef.current;

    if (!track) {
      return null;
    }

    const rect = track.getBoundingClientRect();
    const rawLocation = ((clientX - rect.left) / rect.width) * 100;

    return Math.round(clampPercent(rawLocation));
  };

  const updateStopFromPointer = (id: string, clientX: number) => {
    const nextLocation = getLocationFromPointer(clientX);

    if (nextLocation === null) {
      return;
    }

    onUpdateStop(id, { location: nextLocation }, { history: "skip" });
  };

  const getMidpointFromPointer = (
    currentStop: GradientStop,
    nextStop: GradientStop,
    clientX: number,
  ) => {
    const location = getLocationFromPointer(clientX);
    const span = nextStop.location - currentStop.location;

    if (location === null || span <= 0) {
      return null;
    }

    return clampMidpoint(
      Math.round(((location - currentStop.location) / span) * 100),
    );
  };

  const updateMidpointFromPointer = (
    currentStop: GradientStop,
    nextStop: GradientStop,
    clientX: number,
  ) => {
    const midpoint = getMidpointFromPointer(currentStop, nextStop, clientX);

    if (midpoint === null) {
      return;
    }

    onUpdateStop(currentStop.id, { midpoint }, { history: "skip" });
  };

  const handleTrackDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    const location = getLocationFromPointer(event.clientX);

    if (
      location === null ||
      (target instanceof Element &&
        target.closest(
          `button[aria-label^="${noun} stop"], button[aria-label^="${noun} midpoint"]`,
        ))
    ) {
      return;
    }

    onAddStop({
      color: sampleStopColor(stops, location),
      location,
      opacity: selectedStop?.opacity ?? 100,
    });
  };

  const clearDragListeners = (listenersRef: {
    current: DragListeners | null;
  }) => {
    const listeners = listenersRef.current;

    if (!listeners) {
      return;
    }

    document.removeEventListener("pointermove", listeners.move);
    document.removeEventListener("pointerup", listeners.end);
    document.removeEventListener("pointercancel", listeners.end);
    listenersRef.current = null;
  };

  const handleStopPointerDown = (
    event: PointerEvent<HTMLButtonElement>,
    id: string,
  ) => {
    event.preventDefault();
    clearDragListeners(stopDragListenersRef);
    activeStopDragRef.current = { id, pointerId: event.pointerId };
    onSelectStop(id);
    onInteractionStart();
    updateStopFromPointer(id, event.clientX);

    const move = (nativeEvent: globalThis.PointerEvent) => {
      const activeDrag = activeStopDragRef.current;

      if (!activeDrag || activeDrag.pointerId !== nativeEvent.pointerId) {
        return;
      }

      nativeEvent.preventDefault();
      updateStopFromPointer(activeDrag.id, nativeEvent.clientX);
    };

    const end = (nativeEvent: globalThis.PointerEvent) => {
      const activeDrag = activeStopDragRef.current;

      if (!activeDrag || activeDrag.pointerId !== nativeEvent.pointerId) {
        return;
      }

      activeStopDragRef.current = null;
      clearDragListeners(stopDragListenersRef);
      onInteractionEnd();
    };

    stopDragListenersRef.current = { end, move };
    document.addEventListener("pointermove", move, { passive: false });
    document.addEventListener("pointerup", end);
    document.addEventListener("pointercancel", end);
  };

  const handleMidpointPointerDown = (
    event: PointerEvent<HTMLButtonElement>,
    currentStop: GradientStop,
    nextStop: GradientStop,
  ) => {
    event.preventDefault();
    clearDragListeners(midpointDragListenersRef);
    activeMidpointDragRef.current = {
      id: currentStop.id,
      pointerId: event.pointerId,
    };
    onInteractionStart();
    updateMidpointFromPointer(currentStop, nextStop, event.clientX);

    const move = (nativeEvent: globalThis.PointerEvent) => {
      const activeDrag = activeMidpointDragRef.current;

      if (!activeDrag || activeDrag.pointerId !== nativeEvent.pointerId) {
        return;
      }

      const latestStops = sortStops(getLatestStops());
      const latestCurrentStop = latestStops.find(
        (stop) => stop.id === activeDrag.id,
      );
      const latestCurrentIndex = latestCurrentStop
        ? latestStops.indexOf(latestCurrentStop)
        : -1;
      const latestNextStop =
        latestCurrentIndex >= 0
          ? latestStops[latestCurrentIndex + 1]
          : undefined;

      if (!latestCurrentStop || !latestNextStop) {
        return;
      }

      nativeEvent.preventDefault();
      updateMidpointFromPointer(
        latestCurrentStop,
        latestNextStop,
        nativeEvent.clientX,
      );
    };

    const end = (nativeEvent: globalThis.PointerEvent) => {
      const activeDrag = activeMidpointDragRef.current;

      if (!activeDrag || activeDrag.pointerId !== nativeEvent.pointerId) {
        return;
      }

      activeMidpointDragRef.current = null;
      clearDragListeners(midpointDragListenersRef);
      onInteractionEnd();
    };

    midpointDragListenersRef.current = { end, move };
    document.addEventListener("pointermove", move, { passive: false });
    document.addEventListener("pointerup", end);
    document.addEventListener("pointercancel", end);
  };

  const KEY_CHANGE: Record<string, number> = {
    ArrowDown: -1,
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: 1,
  };

  const handleMidpointKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    currentStop: GradientStop,
  ) => {
    if (event.key === "Home") {
      event.preventDefault();
      onUpdateStop(currentStop.id, { midpoint: 1 });
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      onUpdateStop(currentStop.id, { midpoint: 99 });
      return;
    }

    const change = KEY_CHANGE[event.key];

    if (change === undefined) {
      return;
    }

    event.preventDefault();
    onUpdateStop(currentStop.id, { midpoint: currentStop.midpoint + change });
  };

  const handleStopKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    stop: GradientStop,
  ) => {
    if (event.key === "Home") {
      event.preventDefault();
      onSelectStop(stop.id);
      onUpdateStop(stop.id, { location: 0 });
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      onSelectStop(stop.id);
      onUpdateStop(stop.id, { location: 100 });
      return;
    }

    const change = KEY_CHANGE[event.key];

    if (change === undefined) {
      return;
    }

    event.preventDefault();
    onSelectStop(stop.id);
    onUpdateStop(stop.id, { location: stop.location + change });
  };

  useEffect(
    () => () => {
      clearDragListeners(stopDragListenersRef);
      clearDragListeners(midpointDragListenersRef);
    },
    [],
  );

  if (!selectedStop) {
    return null;
  }

  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="h-10 px-3">
          <div
            ref={trackRef}
            className="relative h-full"
            onDoubleClick={handleTrackDoubleClick}
          >
            <div className="transparent-checker-sm absolute top-3 right-0 left-0 h-3 overflow-hidden rounded-full border">
              <div className="h-full" style={{ background: trackBackground }} />
            </div>
            {sortedStops.slice(0, -1).map((stop, stopIndex) => {
              const nextStop = sortedStops[stopIndex + 1];
              const midpointLocation = getSegmentMidpointLocation(
                stop,
                nextStop,
              );

              return (
                <button
                  aria-label={`${noun} midpoint ${Math.round(stop.location)}% to ${Math.round(nextStop.location)}%`}
                  aria-valuemax={99}
                  aria-valuemin={1}
                  aria-valuenow={Math.round(clampMidpoint(stop.midpoint))}
                  className="gradient-midpoint-handle absolute top-0 size-2 -translate-x-1/2 touch-none rotate-45"
                  key={`${stop.id}-${nextStop.id}`}
                  onKeyDown={(event) => handleMidpointKeyDown(event, stop)}
                  onPointerDown={(event) =>
                    handleMidpointPointerDown(event, stop, nextStop)
                  }
                  role="slider"
                  style={{ left: `${midpointLocation}%` }}
                  type="button"
                />
              );
            })}
            {sortedStops.map((stop) => (
              <button
                aria-label={`${noun} stop ${Math.round(stop.location)}%`}
                aria-valuemax={100}
                aria-valuemin={0}
                aria-valuenow={Math.round(stop.location)}
                className={cn(
                  "gradient-stop-handle absolute top-2.5 size-4 -translate-x-1/2 touch-none rounded-full",
                  stop.id === selectedStop.id &&
                    "gradient-stop-handle-selected",
                )}
                key={stop.id}
                onClick={() => onSelectStop(stop.id)}
                onKeyDown={(event) => handleStopKeyDown(event, stop)}
                onPointerDown={(event) => handleStopPointerDown(event, stop.id)}
                role="slider"
                style={{
                  backgroundColor: stop.color,
                  left: `${stop.location}%`,
                }}
                type="button"
              />
            ))}
          </div>
        </div>
        <Button
          disabled={!canRemoveStop}
          onClick={() => onRemoveStop(selectedStop.id)}
          size="icon-sm"
          variant="ghost"
        >
          <Trash2 aria-hidden slot="icon-start" />
          {`Remove selected ${lowerNoun} stop`}
        </Button>
      </div>

      <ColorField
        label="Color"
        onChange={(color) =>
          onUpdateStop(selectedStop.id, { color }, { history: "skip" })
        }
        onChangeEnd={onInteractionEnd}
        onChangeStart={onInteractionStart}
        value={selectedStop.color}
      />
      <SliderField
        format={PERCENT_FORMAT}
        label="Location"
        max={100}
        min={0}
        onInteractionEnd={onInteractionEnd}
        onInteractionStart={onInteractionStart}
        onValueChange={(location, options) =>
          onUpdateStop(selectedStop.id, { location }, options)
        }
        step={1}
        value={selectedStop.location}
      />
      <SliderField
        format={PERCENT_FORMAT}
        label="Opacity"
        max={100}
        min={0}
        onInteractionEnd={onInteractionEnd}
        onInteractionStart={onInteractionStart}
        onValueChange={(opacity, options) =>
          onUpdateStop(selectedStop.id, { opacity }, options)
        }
        step={1}
        value={selectedStop.opacity}
      />
    </>
  );
}
