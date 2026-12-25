import type { Box, Vec3 } from '../geom/types';

const DEG = Math.PI / 180;
const STEP = 22.5 * DEG;
const STEPS = 16;
const [LOW, STEEP] = [60 * DEG, 75 * DEG];
const INSIDE = 0.02;

export interface Sight {
  direction: [number, number];
  elevation: number;
}

function crossing(wall: Box, from: Vec3, [dx, dz]: [number, number]): [number, number] | undefined {
  const [cos, sin] = [Math.cos(wall.rotationY), Math.sin(wall.rotationY)];
  const [px, pz] = [from[0] - wall.center[0], from[2] - wall.center[2]];
  const origin = [px * cos - pz * sin, px * sin + pz * cos] as const;
  const along = [dx * cos - dz * sin, dx * sin + dz * cos] as const;
  let [enter, exit] = [-Infinity, Infinity];
  const axes = [
    [origin[0], along[0], wall.size[0] / 2],
    [origin[1], along[1], wall.size[2] / 2],
  ] as const;
  for (const [o, d, h] of axes) {
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(o) > h) return undefined;
      continue;
    }
    const [a, b] = [(-h - o) / d, (h - o) / d];
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
  }
  if (exit < enter || exit <= 0 || enter <= INSIDE) return undefined;
  return [enter, exit];
}

export function hiddenBy(walls: readonly Box[], from: Vec3, sight: Sight): boolean {
  const rise = Math.tan(sight.elevation);
  return walls.some((wall) => {
    const hit = crossing(wall, from, sight.direction);
    if (!hit) return false;
    const [bottom, top] = [wall.center[1] - wall.size[1] / 2, wall.center[1] + wall.size[1] / 2];
    return from[1] + hit[0] * rise < top && from[1] + hit[1] * rise > bottom;
  });
}

function samples(center: Vec3, radius: number): Vec3[] {
  const [reach, low] = [radius * 0.35, center[1] - radius * 0.25];
  return [
    center,
    [center[0] + reach, low, center[2]],
    [center[0] - reach, low, center[2]],
    [center[0], low, center[2] + reach],
    [center[0], low, center[2] - reach],
  ];
}

export function clearSight(
  walls: readonly Box[],
  target: { center: Vec3; radius: number },
  preferred: [number, number],
): Sight {
  const points = samples(target.center, target.radius);
  const base = Math.atan2(preferred[1], preferred[0]);
  let best: { sight: Sight; hidden: number } | undefined;
  for (const elevation of [LOW, STEEP]) {
    for (let n = 0; n < STEPS; n++) {
      const turn = (n % 2 === 0 ? -1 : 1) * Math.ceil(n / 2) * STEP;
      const sight: Sight = {
        direction: [Math.cos(base + turn), Math.sin(base + turn)],
        elevation,
      };
      const hidden = points.filter((point) => hiddenBy(walls, point, sight)).length;
      if (hidden === 0) return sight;
      if (!best || hidden < best.hidden) best = { sight, hidden };
    }
  }
  return best?.sight ?? { direction: preferred, elevation: LOW };
}
