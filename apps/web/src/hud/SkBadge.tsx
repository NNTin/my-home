import { createElement, type ReactNode } from 'react';

export interface SkBadgeProps {
  children?: ReactNode | undefined;
  shown: boolean;
  kind?: 'warn' | undefined;
  count?: number;
  label?: string;
  done?: boolean;
  duration?: number | undefined;
  role?: string;
  'aria-label'?: string;
  className?: string;
  [data: `data-${string}`]: string | undefined;
}

export function SkBadge({
  children,
  shown,
  kind,
  count,
  label,
  done,
  duration,
  role,
  'aria-label': ariaLabel,
  className,
  ...data
}: SkBadgeProps) {
  return createElement(
    'sakuga-badge',
    {
      shown,
      kind,
      count,
      label,
      done: done || undefined,
      duration,
      role,
      'aria-label': ariaLabel,
      className,
      ...data,
    },
    children,
  );
}
