import type { SpotPosture } from '@my-home/shared';
import type { AgentPath } from './nav';

export const WALK_SPEED = 1.2;
export const TURN_REACH = 0.3;

export interface Rest {
  x: number;
  y: number;
  z: number;
  yaw: number;
  levelId: string | undefined;
  posture: SpotPosture;
}

export interface Step {
  x: number;
  y: number;
  z: number;
  yaw: number;
  levelId: string | undefined;
}

interface Leg {
  from: Step;
  to: Step;
  start: number;
  length: number;
}

export interface Walk {
  legs: Leg[];
  length: number;
  start: number;
  to: Rest;
}

const TURN = Math.PI * 2;

export const headingOf = (dx: number, dz: number) => Math.atan2(-dx, -dz);

export function turnTowards(from: number, to: number, share: number): number {
  const delta = ((((to - from) % TURN) + TURN * 1.5) % TURN) - Math.PI;
  return from + delta * Math.min(1, Math.max(0, share));
}

export function planWalk(
  from: Pick<Rest, 'x' | 'y' | 'z' | 'levelId'>,
  to: Rest,
  path: Pick<AgentPath, 'points'>,
  now: number,
): Walk {
  const corners: Step[] = [
    { ...from, yaw: 0 },
    ...path.points.map(({ x, y, z, levelId }) => ({ x, y, z, yaw: 0, levelId })),
    { ...to },
  ];
  const legs: Leg[] = [];
  let length = 0;
  corners.forEach((b, i) => {
    const a = corners[i - 1];
    if (!a) return;
    const run = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (run < 1e-6) return;
    const yaw = headingOf(b.x - a.x, b.z - a.z);
    legs.push({ from: { ...a, yaw }, to: { ...b, yaw }, start: length, length: run });
    length += run;
  });
  return { legs, length, start: now, to };
}

export const walkMs = (walk: Pick<Walk, 'length'>) => (walk.length / WALK_SPEED) * 1000;

export function walkAt(walk: Walk, now: number): { at: Step; done: boolean; walked: number } {
  const gone = ((now - walk.start) / 1000) * WALK_SPEED;
  const leg = walk.legs.find(({ start, length }) => gone < start + length);
  if (!leg) return { at: { ...walk.to }, done: true, walked: walk.length };
  const share = (gone - leg.start) / leg.length;
  const left = walk.length - gone;
  const yaw =
    left < TURN_REACH
      ? turnTowards(leg.from.yaw, walk.to.yaw, 1 - left / TURN_REACH)
      : leg.from.yaw;
  const mix = (a: number, b: number) => a + (b - a) * share;
  return {
    at: {
      x: mix(leg.from.x, leg.to.x),
      y: mix(leg.from.y, leg.to.y),
      z: mix(leg.from.z, leg.to.z),
      yaw,
      levelId: share < 0.5 ? leg.from.levelId : leg.to.levelId,
    },
    done: false,
    walked: Math.max(0, gone),
  };
}
