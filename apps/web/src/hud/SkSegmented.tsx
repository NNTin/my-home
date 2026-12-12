import { useRuns } from '../scope/useRuns';
import { createElement, useEffect, useRef } from 'react';
import { useHost, useListeners } from './useElement';

export const pickedValue = (event: Event): string | undefined =>
  event
    .composedPath()
    .find(
      (target): target is HTMLElement =>
        target instanceof HTMLElement && target.dataset.value !== undefined,
    )?.dataset.value;

export interface SkSegmentedProps<V extends string> {
  label: string;
  options: readonly { value: V; label: string; name?: string; disabled?: boolean }[];
  value: V;
  size?: 'compact' | undefined;
  disabled?: boolean;
  className?: string;
  onChange(value: V): void;
}

export function SkSegmented<V extends string>({
  label,
  options,
  value,
  size,
  disabled,
  className,
  onChange,
}: SkSegmentedProps<V>) {
  const [host, setHost] = useHost<HTMLElement & { value: string }>();
  const settles = useRuns();
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  });
  useListeners(host, {
    change: (e) => {
      const next = (e as CustomEvent<{ value: string }>).detail?.value;
      const option = options.find((o) => o.value === next);
      if (option && option.value !== value) onChange(option.value);
      settles.start().after(0, () => {
        if (host && host.value !== latest.current) host.value = latest.current;
      });
    },
  });
  return createElement(
    'sakuga-segmented',
    { ref: setHost, label, size, value, className, disabled: disabled || undefined },
    options.map((o) =>
      createElement(
        'option',
        { key: o.value, value: o.value, label: o.name, disabled: o.disabled },
        o.label,
      ),
    ),
  );
}
