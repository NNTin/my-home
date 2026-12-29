import type { Vec3 } from '../geom/types';

export const LOWEST_BLOCKER = 0.05;
export const LAMP_RADIUS = 0.08;

export interface BakeBlocker {
  x: number;
  z: number;
  cos: number;
  sin: number;
  halfWidth: number;
  halfDepth: number;
  bottom: number;
  top: number;
}

export interface BlockerSource {
  position: Vec3;
  rotationY: number;
  size: { width: number; depth: number; height: number };
  mounting?: 'wall' | 'ceiling' | undefined;
}

export function bakeBlockers(items: readonly BlockerSource[]): BakeBlocker[] {
  return items.flatMap(({ position: [x, y, z], rotationY, size, mounting }) =>
    mounting || size.height < LOWEST_BLOCKER
      ? []
      : [
          {
            x,
            z,
            cos: Math.cos(rotationY),
            sin: Math.sin(rotationY),
            halfWidth: size.width / 2,
            halfDepth: size.depth / 2,
            bottom: y,
            top: y + size.height,
          },
        ],
  );
}

const reach = ({ halfWidth, halfDepth }: BakeBlocker) => Math.hypot(halfWidth, halfDepth);

export function blockersIn<T extends { min: Vec3; max: Vec3 }>(
  box: T,
  blockers: readonly BakeBlocker[],
): BakeBlocker[] {
  return blockers.filter((b) => {
    const r = reach(b);
    return (
      b.x + r > box.min[0] &&
      b.x - r < box.max[0] &&
      b.z + r > box.min[2] &&
      b.z - r < box.max[2] &&
      b.top > box.min[1] &&
      b.bottom < box.max[1]
    );
  });
}

export function withBlockers<T extends { min: Vec3; max: Vec3 }>(
  boxes: readonly T[],
  blockers: readonly BakeBlocker[] | undefined,
): (T & { blockers?: BakeBlocker[] })[] {
  if (!blockers || blockers.length === 0) return [...boxes];
  return boxes.map((box) => {
    const inside = blockersIn(box, blockers);
    return inside.length > 0 ? { ...box, blockers: inside } : box;
  });
}

const local = (b: BakeBlocker, [px, py, pz]: Vec3): Vec3 => {
  const [dx, dz] = [px - b.x, pz - b.z];
  return [dx * b.cos - dz * b.sin, py, dx * b.sin + dz * b.cos];
};

export function contains(b: BakeBlocker, p: Vec3): boolean {
  const [x, y, z] = local(b, p);
  return Math.abs(x) <= b.halfWidth && Math.abs(z) <= b.halfDepth && y >= b.bottom && y <= b.top;
}

function slab(
  from: number,
  to: number,
  low: number,
  high: number,
  span: [number, number],
): boolean {
  const d = to - from;
  if (Math.abs(d) < 1e-9) return from >= low && from <= high;
  const [a, b] = [(low - from) / d, (high - from) / d];
  span[0] = Math.max(span[0], Math.min(a, b));
  span[1] = Math.min(span[1], Math.max(a, b));
  return span[0] <= span[1];
}

export function blocks(b: BakeBlocker, from: Vec3, to: Vec3): boolean {
  const [fx, fy, fz] = local(b, from);
  const [tx, ty, tz] = local(b, to);
  const span: [number, number] = [0, 1];
  return (
    slab(fx, tx, -b.halfWidth, b.halfWidth, span) &&
    slab(fz, tz, -b.halfDepth, b.halfDepth, span) &&
    slab(fy, ty, b.bottom, b.top, span) &&
    span[1] > 1e-4 &&
    span[0] < 1
  );
}

const DISC: readonly [number, number][] = [
  [LAMP_RADIUS, 0],
  [-LAMP_RADIUS, 0],
  [0, LAMP_RADIUS],
  [0, -LAMP_RADIUS],
];

export interface Shade {
  blocker: BakeBlocker;
  low: [number, number];
  high: [number, number];
}

const corners = (b: BakeBlocker): [number, number][] =>
  [
    [b.halfWidth, b.halfDepth],
    [-b.halfWidth, b.halfDepth],
    [b.halfWidth, -b.halfDepth],
    [-b.halfWidth, -b.halfDepth],
  ].map(([lx = 0, lz = 0]) => [b.x + lx * b.cos + lz * b.sin, b.z - lx * b.sin + lz * b.cos]);

function shadeOf(b: BakeBlocker, [lx, ly, lz]: Vec3, floor: number): Shade {
  if (ly <= b.top + 1e-3)
    return { blocker: b, low: [-Infinity, -Infinity], high: [Infinity, Infinity] };
  const low: [number, number] = [Infinity, Infinity];
  const high: [number, number] = [-Infinity, -Infinity];
  const reachOf = (h: number) => (ly - floor) / (ly - Math.max(h, floor));
  const far = reachOf(b.top);
  for (const [cx, cz] of corners(b))
    for (const t of [reachOf(b.bottom), far]) {
      const [x, z] = [lx + (cx - lx) * t, lz + (cz - lz) * t];
      low[0] = Math.min(low[0], x - LAMP_RADIUS * far);
      low[1] = Math.min(low[1], z - LAMP_RADIUS * far);
      high[0] = Math.max(high[0], x + LAMP_RADIUS * far);
      high[1] = Math.max(high[1], z + LAMP_RADIUS * far);
    }
  return { blocker: b, low, high };
}

export const shadesFor = (
  lamp: Vec3,
  blockers: readonly BakeBlocker[] | undefined,
  floor: number,
): Shade[] =>
  (blockers ?? []).filter((b) => !contains(b, lamp)).map((b) => shadeOf(b, lamp, floor));

const covers = ({ low, high }: Shade, [x, , z]: Vec3) =>
  x >= low[0] && x <= high[0] && z >= low[1] && z <= high[1];

export function lampSeen(p: Vec3, lamp: Vec3, shades: readonly Shade[]): number {
  const near = shades.filter((shade) => covers(shade, p));
  if (near.length === 0) return 1;
  let seen = 0;
  for (const [ox, oz] of DISC) {
    const at: Vec3 = [lamp[0] + ox, lamp[1], lamp[2] + oz];
    if (!near.some(({ blocker }) => blocks(blocker, p, at))) seen += 1;
  }
  return seen / DISC.length;
}

export const SHADE_STEP = 0.1;

function binned(origin: Vec3, [nx, nz]: [number, number], shades: readonly Shade[]): Shade[][] {
  const bins: Shade[][] = Array.from({ length: nx * nz }, () => []);
  const span = (low: number, high: number, from: number, count: number) => [
    Math.max(0, Math.ceil((low - from) / SHADE_STEP)),
    Math.min(count - 1, Math.floor((high - from) / SHADE_STEP)),
  ];
  for (const shade of shades) {
    const [i0 = 0, i1 = -1] = span(shade.low[0], shade.high[0], origin[0], nx);
    const [k0 = 0, k1 = -1] = span(shade.low[1], shade.high[1], origin[2], nz);
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) bins[k * nx + i]?.push(shade);
  }
  return bins;
}

export function seenGrid(
  origin: Vec3,
  extent: [number, number],
  lamp: Vec3,
  shades: readonly Shade[],
): (x: number, z: number) => number {
  if (shades.length === 0) return () => 1;
  const nx = Math.ceil(extent[0] / SHADE_STEP) + 1;
  const nz = Math.ceil(extent[1] / SHADE_STEP) + 1;
  const bins = binned(origin, [nx, nz], shades);
  const grid = new Float32Array(nx * nz).fill(-1);
  const node = (i: number, k: number) => {
    const at = Math.min(k, nz - 1) * nx + Math.min(i, nx - 1);
    if ((grid[at] ?? -1) < 0) {
      const p: Vec3 = [origin[0] + i * SHADE_STEP, origin[1], origin[2] + k * SHADE_STEP];
      grid[at] = lampSeen(p, lamp, bins[at] ?? []);
    }
    return grid[at] ?? 1;
  };
  return (x, z) => {
    const [u, v] = [(x - origin[0]) / SHADE_STEP, (z - origin[2]) / SHADE_STEP];
    const [i, k] = [Math.floor(u), Math.floor(v)];
    const [fu, fv] = [u - i, v - k];
    const top = node(i, k) * (1 - fu) + node(i + 1, k) * fu;
    const bottom = node(i, k + 1) * (1 - fu) + node(i + 1, k + 1) * fu;
    return top * (1 - fv) + bottom * fv;
  };
}
