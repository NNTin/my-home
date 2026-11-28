import { createElement, type ReactNode } from 'react';

export interface SkFoldProps {
  title: string;
  note?: ReactNode;
  defaultOpen?: boolean;
  size?: 'compact';
  className?: string;
  children?: ReactNode;
}

export function SkFold({ title, note, defaultOpen, size, className, children }: SkFoldProps) {
  return createElement(
    'sakuga-fold',
    {
      role: 'group',
      'aria-label': title,
      open: defaultOpen || undefined,
      size,
      className,
    },
    createElement('span', { slot: 'summary' }, title),
    note !== undefined && createElement('span', { slot: 'note' }, note),
    children,
  );
}
