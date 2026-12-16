import { DOOR_OPEN_DEGREES, type DoorSwing } from '@my-home/shared';
import type { Rays } from './rays';

export const SUPPORT_LEAST = 25;
const REACH_M = 4.5;
const LOW_M = 0.35;
const HEIGHT_M = 1.9;
const TOP_GAP_M = 0.15;
const MARGIN_M = 0.25;
const SLAB_FROM = 0.15;
const SLAB_TO = 0.85;
const BINS = 8;
const BIN_LEAST = 3;
const COVERED_LEAST = 3;
const COVERED_FULL = 6;
const CLOSED_TILT_DEGREES = 20;
const CLOSED_PASSES_MOST = 0.65;
const PAIR_APART = 0.15;
const PAIRS = 400;
const NEAR_M = 0.3;
const JAMB_M = 0.05;
const HINGE_M = 0.3;
const INLIER_M = 0.04;
const EXTENT = 0.5;
const TRIES = 240;
const SHORTEST_M = 0.2;
const LEAF_FULL = 50;
const LEAF_SPAN = 0.8;
const CLEAR_M = 0.1;
const OUT_LEAST = 8;
const OPEN_MOST = 95;
const MOST_NEAR = 700;

export interface DoorFit {
  openingId: string;
  angle: number;
  confidence: number;
  support: number;
  through: number;
}

type Point = readonly [number, number];

interface Doorway {
  toward: number;
  slab: Point[];
  held: number[];
  passed: number[];
  aimed: number[];
  near: Point[];
}

const toDegrees = (radians: number) => (radians * 180) / Math.PI;

function seeded(seed: number) {
  let state = seed >>> 0;
  return (below: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

interface Frame {
  eye: Point;
  height: number;
  width: number;
  half: number;
  low: number;
  high: number;
  back: number;
  front: number;
  from: number;
  to: number;
}

const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0];

function aimedAt(f: Frame, [u, v]: Point, end: number): number | null {
  const [eu, ev] = f.eye;
  const ray: Point = [u - eu, v - ev];
  if (ray[1] === 0) return null;
  const reach = Math.min(1, -ev / ray[1]);
  if (reach <= 0) return null;
  const crossing = f.height + reach * (end - f.height);
  if (crossing < f.low || crossing > f.high) return null;
  const left: Point = [f.from - eu, -ev];
  const right: Point = [f.to - eu, -ev];
  const turn = Math.sign(cross(left, right));
  if (Math.sign(cross(left, ray)) !== turn || Math.sign(cross(ray, right)) !== turn) return null;
  return eu + (-ev / ray[1]) * ray[0];
}

function isNear(f: Frame, [u, v]: Point): boolean {
  const wall = (u < JAMB_M || u > f.width - JAMB_M) && Math.abs(v) <= f.half + JAMB_M;
  return !wall && Math.hypot(u, v) <= f.width + NEAR_M && v >= f.back;
}

const inSlab = (f: Frame, [u, v]: Point) => u >= f.from && u <= f.to && v >= f.back && v <= f.front;

function passedAt(f: Frame, [u, v]: Point, end: number): number | null {
  const [eu, ev] = f.eye;
  const dv = v - ev;
  if (Math.abs(dv) < 1e-9) return null;
  const enter = Math.min((f.back - ev) / dv, (f.front - ev) / dv);
  const leave = Math.max((f.back - ev) / dv, (f.front - ev) / dv);
  if (enter <= 0 || leave >= 1) return null;
  const middle = (enter + leave) / 2;
  const at = eu + middle * (u - eu);
  const height = f.height + middle * (end - f.height);
  return at >= f.from && at <= f.to && height >= f.low && height <= f.high ? at : null;
}

function frameOf(
  swing: DoorSwing,
  eye: Rays['eye'],
): Frame & { local(x: number, z: number): Point } {
  const { pivot, closed, opened, width, thickness, bottom, top } = swing;
  const local = (x: number, z: number): Point => {
    const dx = x - pivot[0];
    const dz = z - pivot[1];
    return [dx * closed[0] + dz * closed[1], dx * opened[0] + dz * opened[1]];
  };
  return {
    local,
    eye: local(eye.x, eye.z),
    height: eye.height,
    width,
    half: thickness / 2,
    low: bottom + LOW_M,
    high: Math.min(top - TOP_GAP_M, bottom + HEIGHT_M),
    back: -thickness / 2 - MARGIN_M,
    front: thickness / 2 + MARGIN_M,
    from: SLAB_FROM * width,
    to: SLAB_TO * width,
  };
}

function doorway(swing: DoorSwing, { eye, ends }: Rays): Doorway {
  const f = frameOf(swing, eye);
  const count = (bins: number[], u: number) => {
    const k = Math.min(BINS - 1, Math.floor(((u - f.from) / (f.to - f.from)) * BINS));
    bins[k] = (bins[k] ?? 0) + 1;
  };
  const way: Doorway = {
    toward: 0,
    slab: [],
    held: new Array<number>(BINS).fill(0),
    passed: new Array<number>(BINS).fill(0),
    aimed: new Array<number>(BINS).fill(0),
    near: [],
  };
  for (const end of ends) {
    const point = f.local(end.x, end.z);
    const aimed = aimedAt(f, point, end.height);
    if (aimed !== null) {
      way.toward++;
      if (aimed >= f.from && aimed <= f.to) count(way.aimed, aimed);
    }
    const inBand = end.height >= f.low && end.height <= f.high;
    if (inBand && isNear(f, point)) way.near.push(point);
    if (inBand && inSlab(f, point)) {
      way.slab.push(point);
      count(way.held, point[0]);
      continue;
    }
    const passed = passedAt(f, point, end.height);
    if (passed !== null) count(way.passed, passed);
  }
  return way;
}

const sum = (values: readonly number[]) => values.reduce((total, n) => total + n, 0);

function blocked({ held, passed }: Doorway, width: number, angle: number): boolean {
  const from = SLAB_FROM * width;
  const size = ((SLAB_TO - SLAB_FROM) * width) / BINS;
  const free = width * Math.cos((angle * Math.PI) / 180) + CLEAR_M;
  let full = 0;
  let clear = 0;
  held.forEach((n, k) => {
    if (from + (k + 0.5) * size <= free) return;
    const through = passed[k] ?? 0;
    if (n >= BIN_LEAST && n >= through) full++;
    else if (through >= BIN_LEAST) clear++;
  });
  return full > 0 && full >= clear;
}

function tilt(slab: readonly Point[], width: number): number | null {
  const pick = seeded(slab.length);
  const slopes: number[] = [];
  for (let k = 0; k < PAIRS; k++) {
    const a = slab[pick(slab.length)];
    const b = slab[pick(slab.length)];
    if (!a || !b || Math.abs(a[0] - b[0]) <= PAIR_APART * width) continue;
    const [first, second] = a[0] < b[0] ? [a, b] : [b, a];
    slopes.push(toDegrees(Math.atan2(second[1] - first[1], second[0] - first[0])));
  }
  if (slopes.length === 0) return null;
  slopes.sort((x, y) => x - y);
  return slopes[Math.floor(slopes.length / 2)] ?? null;
}

interface Leaf {
  count: number;
  angle: number;
  extent: number;
  out: number;
}

function inliers(near: readonly Point[], nx: number, nz: number, offset: number, front: number) {
  let count = 0;
  let out = 0;
  let least = Infinity;
  let most = -Infinity;
  let far = -Infinity;
  for (const [u, v] of near)
    if (Math.abs(nx * u + nz * v + offset) <= INLIER_M) {
      count++;
      if (v > front) out++;
      const along = nz * u - nx * v;
      least = Math.min(least, along);
      if (along > most) {
        most = along;
        far = v;
      }
    }
  return { count, extent: most - least, far, out };
}

function leafLine(near: readonly Point[], width: number, face: number): Leaf | null {
  const pick = seeded(near.length + 1);
  let best: Leaf | null = null;
  for (let k = 0; k < TRIES; k++) {
    const a = near[pick(near.length)];
    const b = near[pick(near.length)];
    if (!a || !b) continue;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < SHORTEST_M) continue;
    const sign = b[1] - a[1] < 0 ? -1 : 1;
    const du = (sign * (b[0] - a[0])) / length;
    const dv = (sign * (b[1] - a[1])) / length;
    const angle = toDegrees(Math.atan2(dv, du));
    if (angle < CLOSED_TILT_DEGREES || angle > OPEN_MOST) continue;
    const offset = dv * a[0] - du * a[1];
    if (Math.abs(offset) > HINGE_M) continue;
    const { count, extent, far, out } = inliers(near, -dv, du, offset, face + MARGIN_M);
    if (extent >= EXTENT * width && far >= face && (!best || count > best.count))
      best = { count, angle, extent, out };
  }
  return best;
}

const thinned = (points: readonly Point[]) => {
  if (points.length <= MOST_NEAR) return points;
  const step = points.length / MOST_NEAR;
  return Array.from({ length: MOST_NEAR }, (_, i) => points[Math.floor(i * step)] as Point);
};

function closedConfidence({ slab, held, passed, aimed }: Doorway, width: number): number | null {
  const support = slab.length;
  const through = sum(passed);
  if (support < SUPPORT_LEAST) return null;
  const share = through / (support + through);
  if (share > CLOSED_PASSES_MOST) return null;
  let covered = 0;
  let known = 0;
  let hidden = 0;
  held.forEach((n, k) => {
    const across = passed[k] ?? 0;
    if (n >= BIN_LEAST && n >= across) covered++;
    if (n + across >= BIN_LEAST) known++;
    else if ((aimed[k] ?? 0) >= BIN_LEAST) hidden++;
  });
  if (covered < COVERED_LEAST || covered * 2 < known) return null;
  const slope = tilt(slab, width);
  if (slope === null || Math.abs(slope) > CLOSED_TILT_DEGREES) return null;
  return Math.min(1, covered / COVERED_FULL) * (covered / (covered + hidden)) * (1 - share);
}

export function fitDoor(swing: DoorSwing, rays: Rays): DoorFit | null {
  const [px, pz] = swing.pivot;
  if (Math.hypot(rays.eye.x - px, rays.eye.z - pz) > REACH_M) return null;
  const way = doorway(swing, rays);
  if (way.toward < SUPPORT_LEAST) return null;
  const fit = (angle: number, confidence: number): DoorFit => ({
    openingId: swing.openingId,
    angle,
    confidence: Math.round(Math.max(0, Math.min(1, confidence)) * 100) / 100,
    support: way.slab.length,
    through: sum(way.passed),
  });
  const closed = closedConfidence(way, swing.width);
  const leaf = leafLine(thinned(way.near), swing.width, swing.thickness / 2);
  const open =
    leaf && leaf.count >= SUPPORT_LEAST && !blocked(way, swing.width, leaf.angle)
      ? Math.min(1, leaf.count / LEAF_FULL) * Math.min(1, leaf.extent / (LEAF_SPAN * swing.width))
      : null;
  if (leaf && open !== null && (closed === null || leaf.out >= OUT_LEAST))
    return fit(Math.min(DOOR_OPEN_DEGREES, leaf.angle), open);
  return closed === null ? null : fit(0, closed);
}

export const fitDoors = (swings: readonly DoorSwing[], rays: Rays): DoorFit[] =>
  swings.flatMap((swing) => fitDoor(swing, rays) ?? []);
