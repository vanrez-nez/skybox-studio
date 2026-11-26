import { useEffect, useMemo, useRef } from "react";
import {
  normalizeGradientStops,
  type GradientPickerValue,
  type GradientStop as PickerStop,
} from "@tweakpad/ui/widgets";
import { GradientPicker } from "@tweakpad/ui/widgets/react";

import {
  ColorField,
  SliderField,
  type HistoryOptions,
} from "@/components/sidebar/fields";
import type { GradientStop } from "@/effects/layers/primitives";

// Linear gradient-stop editor shared by the Gradient and Spot panels: the library Gradient picker
// edits the stops on the track (press to add, drag stops and midpoints, remove, keyboard), and the
// selected stop's color, location and opacity are library field rows composed below it.
//
// The picker addresses stops by index, as records `{ position 0–1, color, midpoint 0–1 }` sorted by
// position; the app keeps `{ id, location 0–100, midpoint 1–99, opacity 0–100 }`. The adapter
// below shows the store's stops to the picker (opacity folded into the color as alpha, so the
// track previews it) and turns each proposal back into the store's add / remove / update actions
// by comparing positions, which tells which stop moved, appeared or went away.

type StopUpdate = Partial<Omit<GradientStop, "id">>;
type NewStop = Omit<GradientStop, "id" | "midpoint"> & { midpoint?: number };

const PERCENT = 100;
// A midpoint the picker leaves out of a record: the two colors mix half and half mid-span.
const EVEN_MIDPOINT = 0.5;
const ALPHA_MAX = 255;
// The picker keeps positions and midpoints to four decimals (normalizeGradientStops).
const PICKER_RESOLUTION = 10_000;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const HEX_COLOR_WITH_ALPHA = /^(#[0-9a-f]{6})([0-9a-f]{2})?$/i;

// Changes proposed during a pointer gesture: a press on the track adds a stop, then drags it.
const GESTURE_REASONS: ReadonlySet<string> = new Set(["drag", "track-press"]);
// Proposals that restore the stops from before a gesture (Escape, pointer cancel); no commit follows.
const CANCEL_REASONS: ReadonlySet<string> = new Set(["escape-key", "pointer"]);

const PERCENT_FORMAT: Intl.NumberFormatOptions = {
  maximumFractionDigits: 0,
  style: "unit",
  unit: "percent",
};

function sortStops(stops: readonly GradientStop[]) {
  return [...stops].sort(
    (firstStop, secondStop) => firstStop.location - secondStop.location,
  );
}

function toPickerColor(stop: GradientStop) {
  if (stop.opacity >= PERCENT || !HEX_COLOR.test(stop.color)) {
    return stop.color;
  }

  const alpha = Math.round((Math.max(0, stop.opacity) / PERCENT) * ALPHA_MAX);

  return `${stop.color}${alpha.toString(16).padStart(2, "0")}`;
}

/** The picker's records for stops already sorted by location, index for index. */
function toPickerStops(sortedStops: readonly GradientStop[]) {
  return normalizeGradientStops(
    sortedStops.map((stop) => ({
      color: toPickerColor(stop),
      midpoint: stop.midpoint / PERCENT,
      position: stop.location / PERCENT,
    })),
  );
}

/** A picker fraction (0–1, four decimals) as the app's percent. */
function toPercent(fraction: number) {
  return (
    Math.round(fraction * PICKER_RESOLUTION) / (PICKER_RESOLUTION / PERCENT)
  );
}

/** The color and opacity of a stop the picker sampled (`#rrggbb` or `#rrggbbaa`). */
function fromPickerColor(color: string) {
  const match = HEX_COLOR_WITH_ALPHA.exec(color);

  if (!match) {
    return null;
  }

  return {
    color: match[1].toLowerCase(),
    opacity: match[2]
      ? Math.round((Number.parseInt(match[2], 16) / ALPHA_MAX) * PERCENT)
      : PERCENT,
  };
}

function without<T>(items: readonly T[], index: number) {
  return items.filter((_, itemIndex) => itemIndex !== index);
}

function samePositions(first: readonly number[], second: readonly number[]) {
  return (
    first.length === second.length &&
    first.every((position, index) => position === second[index])
  );
}

/** Indexes to try first: `preferred` (the selected stop), then the rest in order. */
function preferredOrder(length: number, preferred: number) {
  const indexes = Array.from({ length }, (_, index) => index);

  return preferred >= 0 && preferred < length
    ? [preferred, ...without(indexes, preferred)]
    : indexes;
}

/**
 * Tracks one pointer gesture on the picker. A gesture change opens the interaction (once) and is
 * reported as `skip`; the picker's commit, a cancel, or the pointer release closes it. Other
 * changes (keys, the remove Button) are single checkpoints.
 */
function useGestureHistory(onStart: () => void, onEnd: () => void) {
  const activeRef = useRef(false);
  const callbacksRef = useRef({ onEnd, onStart });

  useEffect(() => {
    callbacksRef.current = { onEnd, onStart };
  });

  const gesture = useMemo(() => {
    // The picker commits after it settles; the release only closes a gesture no commit follows.
    const release = () => {
      window.setTimeout(end, 0);
    };
    const end = () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);

      if (!activeRef.current) {
        return;
      }

      activeRef.current = false;
      callbacksRef.current.onEnd();
    };

    return {
      end,
      historyFor(reason: string): HistoryOptions["history"] {
        if (!GESTURE_REASONS.has(reason)) {
          return activeRef.current ? "skip" : "checkpoint";
        }

        if (!activeRef.current) {
          activeRef.current = true;
          callbacksRef.current.onStart();
          window.addEventListener("pointerup", release);
          window.addEventListener("pointercancel", release);
        }

        return "skip";
      },
    };
  }, []);

  useEffect(() => gesture.end, [gesture]);

  return gesture;
}

export type GradientStopEditorProps = {
  /** Reads the stops straight from the store, so each proposal is applied to the latest layout. */
  getLatestStops: () => GradientStop[];
  /** Names the picker and its actions: "Gradient" → "Gradient: Stop 1 of 3", "Remove selected gradient stop". */
  noun: string;
  onAddStop: (stop: NewStop) => void;
  onInteractionEnd: () => void;
  onInteractionStart: () => void;
  onRemoveStop: (id: string) => void;
  onSelectStop: (id: string) => void;
  onUpdateStop: (
    id: string,
    update: StopUpdate,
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
  const gesture = useGestureHistory(onInteractionStart, onInteractionEnd);
  // The ids, index for index, of the picker's latest proposal, valid while the store still holds
  // the stops that proposal produced; the selection the picker proposes next refers to it.
  const alignedRef = useRef<{
    ids: readonly string[];
    stops: readonly GradientStop[];
  } | null>(null);
  const sortedStops = useMemo(() => sortStops(stops), [stops]);
  const pickerStops = useMemo(() => toPickerStops(sortedStops), [sortedStops]);
  const strings = useMemo(
    () => ({ remove: `Remove selected ${noun.toLowerCase()} stop` }),
    [noun],
  );
  const selectedStop =
    stops.find((stop) => stop.id === selectedStopId) ?? sortedStops[0];
  const selectedIndex = selectedStop ? sortedStops.indexOf(selectedStop) : -1;

  const applyProposal = (proposal: GradientPickerValue, reason: string) => {
    const history = gesture.historyFor(reason);
    const options: HistoryOptions = { history };
    const current = sortStops(getLatestStops());
    const currentIds = current.map((stop) => stop.id);
    const currentRecords = toPickerStops(current);
    const currentPositions = currentRecords.map((stop) => stop.position);
    const next = normalizeGradientStops(proposal as readonly PickerStop[]);
    const nextPositions = next.map((stop) => stop.position);
    const preferred = currentIds.indexOf(selectedStopId ?? "");
    let ids: readonly string[] = currentIds;

    if (next.length === current.length + 1) {
      // A press on the track added a stop in the gradient's own color there.
      // The picker places a new stop after any at the same position, so look from the end.
      const added = next
        .map((_, index) => index)
        .reverse()
        .find((index) =>
          samePositions(currentPositions, without(nextPositions, index)),
        );

      if (added !== undefined) {
        const record = next[added];
        const sampled = fromPickerColor(record.color) ?? {
          color: record.color,
          opacity: PERCENT,
        };

        onAddStop({ ...sampled, location: toPercent(record.position) });

        const newId = getLatestStops().find(
          (stop) => !currentIds.includes(stop.id),
        )?.id;

        if (newId) {
          ids = [
            ...currentIds.slice(0, added),
            newId,
            ...currentIds.slice(added),
          ];
        }
      }
    } else if (next.length === current.length - 1) {
      // The remove Button, or Delete on a focused stop.
      const removed = preferredOrder(current.length, preferred).find((index) =>
        samePositions(without(currentPositions, index), nextPositions),
      );

      if (removed !== undefined) {
        onRemoveStop(currentIds[removed]);
        ids = without(currentIds, removed);
      }
    } else if (next.length === current.length) {
      if (samePositions(currentPositions, nextPositions)) {
        // Midpoints moved; positions stay, so indexes line up.
        next.forEach((record, index) => {
          const midpoint = record.midpoint ?? EVEN_MIDPOINT;

          if (midpoint !== (currentRecords[index].midpoint ?? EVEN_MIDPOINT)) {
            onUpdateStop(
              currentIds[index],
              { midpoint: toPercent(midpoint) },
              options,
            );
          }
        });
      } else {
        // One stop moved (the dragged or focused one, which the picker keeps selected), possibly
        // past its neighbors; it keeps its color and midpoint.
        for (const from of preferredOrder(current.length, preferred)) {
          const rest = without(currentPositions, from);
          const candidates = next
            .map((_, index) => index)
            .filter((index) =>
              samePositions(rest, without(nextPositions, index)),
            );
          const to =
            candidates.find(
              (index) => next[index].color === currentRecords[from].color,
            ) ?? candidates[0];

          if (to !== undefined) {
            onUpdateStop(
              currentIds[from],
              { location: toPercent(next[to].position) },
              options,
            );

            const restIds = without(currentIds, from);

            ids = [
              ...restIds.slice(0, to),
              currentIds[from],
              ...restIds.slice(to),
            ];
            break;
          }
        }
      }
    }

    alignedRef.current = { ids, stops: getLatestStops() };

    if (CANCEL_REASONS.has(reason)) {
      gesture.end();
    }
  };

  const selectIndex = (index: number) => {
    const latest = getLatestStops();
    const aligned = alignedRef.current;
    const ids =
      aligned && aligned.stops === latest
        ? aligned.ids
        : sortStops(latest).map((stop) => stop.id);
    const id = ids[index];

    if (id) {
      onSelectStop(id);
    }
  };

  if (!selectedStop) {
    return null;
  }

  return (
    <>
      <GradientPicker
        interpolation="srgb"
        label={noun}
        onSelectionChange={(event) => selectIndex(event.detail.value)}
        onValueChange={(event) =>
          applyProposal(event.detail.value, event.detail.reason)
        }
        onValueCommitted={(event) => {
          if (GESTURE_REASONS.has(event.detail.reason)) {
            gesture.end();
          }
        }}
        selected={selectedIndex}
        strings={strings}
        value={pickerStops}
      />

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
