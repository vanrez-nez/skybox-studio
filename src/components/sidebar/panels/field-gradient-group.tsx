import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Dices, RotateCcw } from "lucide-react";
import { Button, Select, Stack } from "@tweakpad/ui/react";
import {
  normalizeFieldAnchors,
  type FieldGradientAnchor as PickerAnchor,
} from "@tweakpad/ui/widgets";
import { GradientPicker } from "@tweakpad/ui/widgets/react";

import { ColorField, SliderField } from "@/components/sidebar/fields";
import { FIELD_GRADIENT_MAX_ANCHORS } from "@/effects/layers/field-gradient/state";
import type {
  FieldGradientAnchor,
  FieldGradientMode,
  FieldGradientState,
  HistoryUpdateOptions,
} from "@/store/modules/layers";

export type FieldGradientGroupProps = {
  /** Accessible name of the field; each anchor's slider names follow it. */
  label?: string;
  onAddAnchor: (anchor: Omit<FieldGradientAnchor, "id">) => void;
  onInteractionEnd?: () => void;
  onInteractionStart?: () => void;
  onRandomize?: () => void;
  onRemoveAnchor: (id: string) => void;
  onReset?: () => void;
  onSelectAnchor: (id: string) => void;
  onSetAmplitude: (amplitude: number, options?: HistoryUpdateOptions) => void;
  onSetFrequency: (frequency: number, options?: HistoryUpdateOptions) => void;
  onSetMode: (mode: FieldGradientMode) => void;
  onSetPower: (power: number, options?: HistoryUpdateOptions) => void;
  onUpdateAnchor: (
    id: string,
    update: Partial<Omit<FieldGradientAnchor, "id">>,
    options?: HistoryUpdateOptions,
  ) => void;
  showActions?: boolean;
  value: FieldGradientState;
};

type HistoryMode = NonNullable<HistoryUpdateOptions["history"]>;

function sameAnchor(first: PickerAnchor | undefined, second: PickerAnchor | undefined) {
  return (
    !!first &&
    !!second &&
    first.x === second.x &&
    first.y === second.y &&
    first.color === second.color
  );
}

function useLatest<T>(value: T) {
  const ref = useRef(value);

  useLayoutEffect(() => {
    ref.current = value;
  });

  return ref;
}

/**
 * One pointer gesture on the field (an anchor drag) as one undo step: the first `drag` proposal
 * opens the interaction and every change inside it is `skip`; the picker's commit — or the
 * pointer release, if no commit follows — closes it. Anything else is a single checkpoint.
 */
function useFieldGesture(onStart?: () => void, onEnd?: () => void) {
  const activeRef = useRef(false);
  const startRef = useLatest(onStart);
  const endRef = useLatest(onEnd);

  const end = () => {
    if (!activeRef.current) {
      return;
    }

    activeRef.current = false;
    endRef.current?.();
  };

  const release = () => {
    window.setTimeout(end, 0);
  };

  // A gesture cut short by unmounting still closes its interaction.
  useEffect(() => () => end(), []);

  return {
    historyFor(reason: string): HistoryMode {
      if (activeRef.current) {
        return "skip";
      }

      if (reason !== "drag") {
        return "checkpoint";
      }

      activeRef.current = true;
      startRef.current?.();

      return "skip";
    },
    onCommit: end,
    onPointerDown: () => {
      window.addEventListener("pointerup", release, { once: true });
      window.addEventListener("pointercancel", release, { once: true });
    },
  };
}

export function FieldGradientGroup({
  label = "Field gradient",
  onAddAnchor,
  onInteractionEnd,
  onInteractionStart,
  onRandomize,
  onRemoveAnchor,
  onReset,
  onSelectAnchor,
  onSetAmplitude,
  onSetFrequency,
  onSetMode,
  onSetPower,
  onUpdateAnchor,
  showActions = true,
  value,
}: FieldGradientGroupProps) {
  // The picker addresses anchors by index; the store by id. The latest store anchors map one to
  // the other (refreshed on render, and right after a removal so the selection that follows it
  // lands on the remaining anchors).
  const anchorsRef = useLatest(value.anchors);
  const gesture = useFieldGesture(onInteractionStart, onInteractionEnd);
  const pickerValue = useMemo(
    () =>
      normalizeFieldAnchors(
        value.anchors.map(({ color, x, y }) => ({ color, x, y })),
      ),
    [value.anchors],
  );
  const selectedIndex = Math.max(
    0,
    value.anchors.findIndex((anchor) => anchor.id === value.selectedAnchorId),
  );
  const selectedAnchor = value.anchors[selectedIndex];

  const applyProposal = (
    next: readonly PickerAnchor[],
    previous: readonly PickerAnchor[],
    reason: string,
  ) => {
    const anchors = anchorsRef.current;

    if (previous.length !== anchors.length) {
      return;
    }

    const history = gesture.historyFor(reason);

    if (next.length === previous.length + 1) {
      // A double press appends an anchor in the field's own color there.
      const added = next[next.length - 1];

      onAddAnchor({ color: added.color, x: added.x, y: added.y });
      return;
    }

    if (next.length === previous.length - 1) {
      const index = previous.findIndex(
        (anchor, position) => !sameAnchor(anchor, next[position]),
      );
      const removed = anchors[index];

      if (removed) {
        onRemoveAnchor(removed.id);
        anchorsRef.current = anchors.filter((anchor) => anchor !== removed);
      }

      return;
    }

    if (next.length !== previous.length) {
      return;
    }

    next.forEach((anchor, index) => {
      const before = previous[index];
      const update: Partial<Omit<FieldGradientAnchor, "id">> = {};

      if (anchor.x !== before.x || anchor.y !== before.y) {
        update.x = anchor.x;
        update.y = anchor.y;
      }

      if (anchor.color !== before.color) {
        update.color = anchor.color;
      }

      if (Object.keys(update).length) {
        onUpdateAnchor(anchors[index].id, update, { history });
      }
    });
  };

  return (
    <Stack gap={2}>
      <GradientPicker
        falloff={value.mode}
        interpolation="srgb"
        label={label}
        maxStops={FIELD_GRADIENT_MAX_ANCHORS}
        onPointerDown={gesture.onPointerDown}
        onSelectionChange={(event) => {
          // An index past the known anchors is a just-added one, which the store already selects.
          const id = anchorsRef.current[event.detail.value]?.id;

          if (id) {
            onSelectAnchor(id);
          }
        }}
        onValueChange={(event) =>
          applyProposal(
            event.detail.value as readonly PickerAnchor[],
            event.detail.previousValue as readonly PickerAnchor[],
            event.detail.reason,
          )
        }
        onValueCommitted={gesture.onCommit}
        power={value.power}
        projection="equirectangular"
        selected={value.anchors.length ? selectedIndex : -1}
        size="sm"
        value={pickerValue}
        variant="field"
        warpAmplitude={value.amplitude}
        warpFrequency={value.frequency}
      />

      {selectedAnchor ? (
        <ColorField
          label="Color"
          onChange={(color) =>
            onUpdateAnchor(selectedAnchor.id, { color }, { history: "skip" })
          }
          onChangeEnd={onInteractionEnd}
          onChangeStart={onInteractionStart}
          value={selectedAnchor.color}
        />
      ) : null}

      <Select
        label="Mode"
        onValueChange={(event) =>
          onSetMode(event.detail.value as FieldGradientMode)
        }
        value={value.mode}
        variant="inline"
        copyable={false}
      >
        <option value="inverse-distance">Inverse Dist</option>
        <option value="gaussian">Gaussian</option>
      </Select>

      <SliderField
        label="Power p"
        max={6}
        min={0.4}
        onInteractionEnd={onInteractionEnd}
        onInteractionStart={onInteractionStart}
        onValueChange={(nextValue, options) => onSetPower(nextValue, options)}
        step={0.05}
        value={value.power}
      />
      <SliderField
        label="Amplitude"
        max={0.6}
        min={0}
        onInteractionEnd={onInteractionEnd}
        onInteractionStart={onInteractionStart}
        onValueChange={(nextValue, options) =>
          onSetAmplitude(nextValue, options)
        }
        step={0.005}
        value={value.amplitude}
      />
      <SliderField
        label="Freq"
        max={4}
        min={0.3}
        onInteractionEnd={onInteractionEnd}
        onInteractionStart={onInteractionStart}
        onValueChange={(nextValue, options) =>
          onSetFrequency(nextValue, options)
        }
        step={0.05}
        value={value.frequency}
      />

      {showActions ? (
        <Stack direction="row" gap={2} wrap="wrap">
          <Button onClick={onReset} size="sm" variant="outline">
            <RotateCcw aria-hidden slot="icon-start" />
            Reset
          </Button>
          <Button onClick={onRandomize} size="sm" variant="outline">
            <Dices aria-hidden slot="icon-start" />
            Randomize
          </Button>
        </Stack>
      ) : null}
    </Stack>
  );
}
