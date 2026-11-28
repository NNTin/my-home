import { createElement, useEffect, useState, type ReactNode } from 'react';
import { useHost } from './useElement';

export interface SkPanelProps {
  children?: ReactNode;
  label: string;
  kind?: 'note' | 'dialog';
  size?: 'compact';
  arrive?: boolean;
  className?: string;
  [data: `data-${string}`]: string | undefined;
}

export function SkPanel({ children, label, kind, size, arrive, className, ...data }: SkPanelProps) {
  const [host, setHost] = useHost<HTMLElement>();
  const [lands] = useState(arrive);
  useEffect(() => {
    if (host && lands) Reflect.set(host, 'shown', true);
  }, [host, lands]);
  return createElement(
    'sakuga-panel',
    { ref: setHost, shown: lands ? undefined : true, label, kind, size, className, ...data },
    children,
  );
}
