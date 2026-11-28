import { createElement } from 'react';
import { useHost, useListeners, useProperties } from './useElement';

export interface SkSliderProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  disabled?: boolean;
  className?: string;
  onInput?(value: number): void;
  onChange?(value: number): void;
}

export function SkSlider({
  label,
  value,
  min,
  max,
  step,
  unit,
  disabled,
  className,
  onInput,
  onChange,
}: SkSliderProps) {
  const [host, setHost] = useHost<HTMLElement & { value: string; valueAsNumber: number }>();
  useProperties(host, { value: String(value) });
  useListeners(host, {
    input: onInput && (() => host && onInput(host.valueAsNumber)),
    change: onChange && (() => host && onChange(host.valueAsNumber)),
  });
  return createElement('sakuga-slider', {
    ref: setHost,
    label,
    min,
    max,
    step,
    unit,
    value: String(value),
    className,
    disabled: disabled || undefined,
  });
}
