import {
  ColorField,
  SliderField,
  ToggleField,
} from "@/components/sidebar/fields";

// Field rows for the Preview panels. Scene and scenario params apply straight to the store, so
// these rows carry no undo interaction of their own.

export function SliderRow({
  format,
  label,
  max,
  min,
  onChange,
  step,
  value,
}: {
  format?: Intl.NumberFormatOptions;
  label: string;
  max: number;
  min: number;
  onChange: (value: number) => void;
  step: number;
  value: number;
}) {
  return (
    <SliderField
      format={format}
      label={label}
      max={max}
      min={min}
      onValueChange={(next) => onChange(next)}
      step={step}
      value={value}
    />
  );
}

export function ColorRow({
  label,
  onChange,
  value,
}: {
  label: string;
  onChange: (color: string) => void;
  value: string;
}) {
  return <ColorField label={label} onChange={onChange} value={value} />;
}

export function ToggleRow({
  label,
  onChange,
  value,
}: {
  label: string;
  onChange: (checked: boolean) => void;
  value: boolean;
}) {
  return (
    <ToggleField checked={value} onCheckedChange={onChange}>
      {label}
    </ToggleField>
  );
}
