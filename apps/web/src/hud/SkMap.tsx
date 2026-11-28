import { createElement, type ReactNode } from 'react';

export interface SkMapProps {
  large: boolean;
  className?: string;
  children?: ReactNode;
  hostRef?: (el: HTMLElement | null) => void;
}

export function SkMap({ large, className, children, hostRef }: SkMapProps) {
  return createElement(
    'sakuga-map',
    { ref: hostRef, className, large: large || undefined },
    children,
  );
}

export function mapPlaced(el: HTMLElement | null, x: number, y: number) {
  (el as (HTMLElement & { placed?(x: number, y: number): void }) | null)?.placed?.(x, y);
}
