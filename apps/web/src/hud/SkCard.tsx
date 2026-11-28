import { createElement, type ReactNode } from 'react';
import { useHost, useListeners } from './useElement';
import { useLink } from './useLink';

export interface SkCardProps {
  children?: ReactNode;
  label?: string;
  description?: string;
  href?: string;
  selected?: boolean;
  disabled?: boolean;
  className?: string;
  onClick?(): void;
  [data: `data-${string}`]: string | undefined;
}

export function SkCard({
  children,
  label,
  description,
  href,
  selected,
  disabled,
  className,
  onClick,
  ...data
}: SkCardProps) {
  const [host, setHost] = useHost<HTMLElement>();
  useListeners(host, { click: onClick && (() => onClick()) });
  useLink(host, href);
  return createElement(
    'sakuga-card',
    {
      ref: setHost,
      label,
      description,
      href,
      selected,
      disabled: disabled || undefined,
      className,
      ...data,
    },
    children,
  );
}
