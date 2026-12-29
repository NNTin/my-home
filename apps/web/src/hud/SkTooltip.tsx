import { createElement, type ReactNode } from 'react';
import { useHost, useListeners } from './useElement';

export interface SkTooltipProps {
  text: string;
  label: string;
  size?: 'compact' | undefined;
  wide?: boolean;
  className?: string;
  onToggle?: (open: boolean) => void;
  children?: ReactNode;
}

export function SkTooltip({
  text,
  label,
  size,
  wide,
  className,
  onToggle,
  children,
}: SkTooltipProps) {
  const [host, setHost] = useHost<HTMLElement>();
  useListeners(host, { toggle: onToggle && (() => onToggle(host?.hasAttribute('open') ?? false)) });
  return createElement(
    'sakuga-tooltip',
    { ref: setHost, text, label, size, wide: wide || undefined, className },
    createElement('span', { 'aria-hidden': 'true' }, 'i'),
    children != null && children !== false
      ? createElement('div', { slot: 'hint', className: 'tip-hint' }, children)
      : null,
  );
}
