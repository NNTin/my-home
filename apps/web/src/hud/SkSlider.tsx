import { createElement, useState } from 'react';
import { useHost, useListeners, useProperties } from './useElement';

export interface SkSliderProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  text?(value: number): string;
  head?: boolean;
  size?: 'compact';
  disabled?: boolean;
  className?: string;
  onInput?(value: number): void;
  onChange?(value: number): void;
}

const byStep = (value: number, step = 1) =>
  Number(value.toFixed(String(step).split('.')[1]?.length ?? 0));

export function SkSlider({
  label,
  value,
  min,
  max,
  step,
  unit = '',
  text,
  head = true,
  size,
  disabled,
  className,
  onInput,
  onChange,
}: SkSliderProps) {
  const [host, setHost] = useHost<HTMLElement & { value: string; valueAsNumber: number }>();
  const [held, setHeld] = useState<{ from: number; at: number }>();
  const shown = held && held.from === value ? held.at : value;
  useProperties(host, { value: String(value) });
  useListeners(host, {
    input: () => {
      if (!host) return;
      setHeld({ from: value, at: host.valueAsNumber });
      onInput?.(host.valueAsNumber);
    },
    change: onChange && (() => host && onChange(host.valueAsNumber)),
  });
  const slider = createElement('sakuga-slider', {
    ref: setHost,
    label: text ? `${label}, ${text(value)}` : label,
    min,
    max,
    step,
    unit,
    value: String(value),
    size,
    className: head ? undefined : className,
    disabled: disabled || undefined,
  });
  if (!head) return slider;
  return (
    <span className={['sk-slider-row', className].filter(Boolean).join(' ')}>
      <span className="sk-slider-words" aria-hidden="true">
        <span className="sk-slider-name">{label}</span>
        <span className="sk-slider-value">
          {text ? text(shown) : `${byStep(shown, step)}${unit}`}
        </span>
      </span>
      {slider}
    </span>
  );
}
