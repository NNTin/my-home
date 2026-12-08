import { add, length, scale, sub, type Vec2 } from '@my-home/shared';
import { useRef, useState, type PointerEvent } from 'react';
import type { Projection } from './layoutPlan';

export interface PlanView {
  scale: number;
  offset: Vec2;
}

export const WHOLE_PLAN: PlanView = { scale: 1, offset: [0, 0] };
const MAX_SCALE = 6;

export function zoomed(projection: Projection, view: PlanView): Projection {
  return {
    pixelsPerMetre: projection.pixelsPerMetre * view.scale,
    project: (point) => add(scale(projection.project(point), view.scale), view.offset),
    unproject: (pixel) => projection.unproject(scale(sub(pixel, view.offset), 1 / view.scale)),
  };
}

export interface Pinch {
  view: PlanView;
  a: Vec2;
  b: Vec2;
}

const middle = (a: Vec2, b: Vec2): Vec2 => scale(add(a, b), 0.5);

export function pinched(start: Pinch, a: Vec2, b: Vec2): PlanView {
  const ratio = length(sub(b, a)) / (length(sub(start.b, start.a)) || 1);
  const next = Math.min(MAX_SCALE, Math.max(1, start.view.scale * ratio));
  const from = middle(start.a, start.b);
  const to = middle(a, b);
  const grow = next / start.view.scale;
  if (next === 1) return WHOLE_PLAN;
  return { scale: next, offset: sub(to, scale(sub(from, start.view.offset), grow)) };
}

type Pointer = PointerEvent<HTMLCanvasElement>;
const at = (event: Pointer): Vec2 => {
  const { left, top } = event.currentTarget.getBoundingClientRect();
  return [event.clientX - left, event.clientY - top];
};

export function usePlanZoom() {
  const [view, setView] = useState<PlanView>(WHOLE_PLAN);
  const touches = useRef(new Map<number, Vec2>());
  const pinch = useRef<Pinch | undefined>(undefined);
  const pair = () => [...touches.current.values()].slice(0, 2);
  return {
    view,
    down(event: Pointer) {
      if (event.pointerType !== 'touch') return false;
      touches.current.set(event.pointerId, at(event));
      const [a, b] = pair();
      if (!a || !b) return false;
      pinch.current = { view, a, b };
      return true;
    },
    move(event: Pointer) {
      if (!touches.current.has(event.pointerId)) return false;
      touches.current.set(event.pointerId, at(event));
      const [a, b] = pair();
      if (!pinch.current || !a || !b) return false;
      setView(pinched(pinch.current, a, b));
      return true;
    },
    up(event: Pointer) {
      touches.current.delete(event.pointerId);
      if (touches.current.size < 2) pinch.current = undefined;
    },
  };
}
