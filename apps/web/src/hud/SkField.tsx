import { createElement, type ReactNode } from 'react';

export interface SkFieldProps {
  children: ReactNode;
  label?: string;
  size?: 'compact';
  invalid?: boolean;
  className?: string;
}

export function SkField({ children, label, size, invalid, className }: SkFieldProps) {
  return createElement(
    'sakuga-field',
    { label, size, className, invalid: invalid || undefined },
    children,
  );
}
