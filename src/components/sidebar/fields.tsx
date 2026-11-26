import { useEffect, useRef, useState, type ReactNode } from "react";
import { ColorInput, Input, Slider, Switch } from "@tweakpad/ui/react";
import { ColorPicker } from "@tweakpad/ui/widgets/react";

// Shared inline field rows for the sidebar panels and dialogs. Each maps the library control's
// proposal/commit events onto the editor's undo contract: edits made during a pointer gesture are
// `history: "skip"` and bracketed by onInteractionStart/End (one undo step per drag); keyboard and
// typed edits are single `"checkpoint"` changes.

export type HistoryOptions = { history?: "checkpoint" | "skip" };

type InteractionProps = {
  onInteractionEnd?: () => void;
  onInteractionStart?: () => void;
};

// The picker's saved swatches (the presets the editor has always offered) sit in their own view.
const COLOR_SWATCHES = ["#ff6a00", "#ffd000", "#ff8a00", "#ffffff", "#111820"];
const COLOR_VIEWS = ["area"] as const;

function stepDecimals(step: number) {
  const text = String(step);
  const dot = text.indexOf(".");

  return dot < 0 ? 0 : text.length - dot - 1;
}

function useLatest<T>(value: T) {
  const ref = useRef(value);

  useEffect(() => {
    ref.current = value;
  });

  return ref;
}

/**
 * Tracks one pointer gesture on a control. A change proposed while the pointer is down opens the
 * interaction (once) and is reported as `skip`; the control's commit — or the pointer release, if
 * no commit follows — closes it.
 */
function useGestureHistory({
  onInteractionEnd,
  onInteractionStart,
}: InteractionProps) {
  const pointerDownRef = useRef(false);
  const activeRef = useRef(false);
  const startRef = useLatest(onInteractionStart);
  const endRef = useLatest(onInteractionEnd);

  const end = () => {
    if (!activeRef.current) {
      return;
    }

    activeRef.current = false;
    endRef.current?.();
  };

  const release = () => {
    pointerDownRef.current = false;
    window.setTimeout(end, 0);
  };

  return {
    historyForChange(): HistoryOptions["history"] {
      if (!pointerDownRef.current) {
        return "checkpoint";
      }

      if (!activeRef.current) {
        activeRef.current = true;
        startRef.current?.();
      }

      return "skip";
    },
    onCommit: end,
    onPointerDown: () => {
      pointerDownRef.current = true;
      window.addEventListener("pointerup", release, { once: true });
      window.addEventListener("pointercancel", release, { once: true });
    },
  };
}

export type SliderFieldProps = InteractionProps & {
  ariaLabel?: string;
  disabled?: boolean;
  /** Readout format; defaults to the decimals of `step`, without digit grouping. */
  format?: Intl.NumberFormatOptions;
  label?: string;
  max: number;
  min: number;
  onValueChange: (value: number, options: HistoryOptions) => void;
  step: number;
  value: number;
};

/** One inline Slider row: label at the start, a typeable value at the end. */
export function SliderField({
  ariaLabel,
  disabled,
  format,
  label,
  max,
  min,
  onValueChange,
  step,
  value,
  ...interaction
}: SliderFieldProps) {
  const history = useGestureHistory(interaction);

  return (
    <Slider
      aria-label={ariaLabel}
      disabled={disabled}
      editableValue
      format={{
        maximumFractionDigits: stepDecimals(step),
        useGrouping: false,
        ...format,
      }}
      label={label}
      maximum={max}
      minimum={min}
      onPointerDown={history.onPointerDown}
      onTpValueCommit={history.onCommit}
      onValueChange={(event) => {
        const next = event.detail.value;
        const number = Array.isArray(next) ? next[0] : next;

        if (typeof number === "number" && Number.isFinite(number)) {
          onValueChange(number, { history: history.historyForChange() });
        }
      }}
      step={step}
      value={value}
      variant="inline"
    />
  );
}

export type NumberFieldProps = InteractionProps & {
  /** Names the field when it shows no visible label. */
  ariaLabel?: string;
  disabled?: boolean;
  label?: string;
  max?: number;
  min?: number;
  onValueChange: (value: number) => void;
  /** Decimals kept and shown; defaults to the decimals of `step`. */
  precision?: number;
  step: number;
  value: number;
  /** `inline` (the default) is a labelled sidebar row; `default` is a plain box for compact bars. */
  variant?: "default" | "inline";
};

/**
 * One inline number Input row (‹ value ›, Arrow keys, Shift ×10). Every complete number applies
 * live; while the field has focus it shows the text as typed, so partial text such as "-" or "1."
 * stays editable and the store's formatting never rewrites it mid-edit. Focus brackets the edit as
 * one interaction. Bounds are applied here rather than on the Input: limits such as ±89.9 do not
 * sit on the step grid, which the native input would report invalid.
 */
export function NumberField({
  ariaLabel,
  disabled,
  label,
  max,
  min,
  onInteractionEnd,
  onInteractionStart,
  onValueChange,
  precision,
  step,
  value,
  variant = "inline",
}: NumberFieldProps) {
  const decimals = precision ?? stepDecimals(step);
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <Input
      aria-label={ariaLabel}
      disabled={disabled}
      label={label}
      onBlur={() => {
        setDraft(null);
        onInteractionEnd?.();
      }}
      onFocus={onInteractionStart}
      onValueChange={(event) => {
        const text = event.detail.value ?? "";
        const number = Number(text);

        setDraft(text);

        if (/\d$/.test(text.trim()) && Number.isFinite(number)) {
          onValueChange(
            Math.min(max ?? Infinity, Math.max(min ?? -Infinity, number)),
          );
        }
      }}
      precision={decimals}
      step={String(step)}
      type="number"
      value={draft ?? value.toFixed(decimals)}
      variant={variant}
      copyable={false}
    />
  );
}

export type ColorFieldProps = {
  disabled?: boolean;
  label: string;
  onChange: (color: string) => void;
  onChangeEnd?: () => void;
  onChangeStart?: () => void;
  value: string;
};

/** One inline Color input row that opens the Color picker popup (hex, no alpha). */
export function ColorField({
  disabled,
  label,
  onChange,
  onChangeEnd,
  onChangeStart,
  value,
}: ColorFieldProps) {
  return (
    <ColorPicker
      alpha={false}
      disabled={disabled}
      format="hex"
      formatSelect={false}
      formats={["hex"]}
      onTpOpenChange={(event) => {
        if (event.target !== event.currentTarget) {
          return;
        }

        if (event.detail.value) {
          onChangeStart?.();
        } else {
          onChangeEnd?.();
        }
      }}
      onValueChange={(event) => onChange(String(event.detail.value))}
      picker="popup"
      swatches={COLOR_SWATCHES}
      value={value}
      views={COLOR_VIEWS}
    >
      <ColorInput label={label} slot="trigger" variant="inline" />
    </ColorPicker>
  );
}

export type ToggleFieldProps = {
  children: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
};

/** One inline Switch row: label at the start, track at the end. */
export function ToggleField({
  checked,
  children,
  disabled,
  onCheckedChange,
}: ToggleFieldProps) {
  return (
    <Switch
      checked={checked}
      disabled={disabled}
      onCheckedChange={(event) => onCheckedChange(event.detail.value === true)}
      variant="inline"
    >
      {children}
    </Switch>
  );
}
