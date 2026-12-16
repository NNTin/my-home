import { DOOR_OPEN_DEGREES, type DoorSwing, type Vec2 } from '@my-home/shared';
import type { Ray, Rays } from './rays';

export const STEP_DEGREES = 3;
export const SUPPORT_LEAST = 12;
const SUPPORT_FULL = 40;
const REACH_M = 4.5;
const LOW_M = 0.35;
const HEIGHT_M = 1.9;
const TOP_GAP_M = 0.15;
const ON_M = 0.05;
const ON_PER_M = 0.02;
const FROM_HINGE = 0.12;
const TO_EDGE = 0.92;
const PAST_M = 0.08;
const APART_DEGREES = 15;
const BINS = 8;
const SOLID_LEAST = 3;
const REFINES = 2;

export interface DoorFit {
  openingId: string;
  angle: number;
  confidence: number;
  support: number;
  through: number;
}

interface Near {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  eyeHeight: number;
  endHeight: number;
  on: number;
}

interface Scored {
  degrees: number;
  support: number;
  through: number;
  value: number;
  solid: number;
  open: number;
}

type Band = readonly [number, number];

const toRad = (degrees: number) => (degrees * Math.PI) / 180;
const toDegrees = (radians: number) => (radians * 180) / Math.PI;

function direction({ closed, opened }: DoorSwing, degrees: number): Vec2 {
  const turn = toRad(degrees);
  return [
    closed[0] * Math.cos(turn) + opened[0] * Math.sin(turn),
    closed[1] * Math.cos(turn) + opened[1] * Math.sin(turn),
  ];
}

function passesBy({ pivot, width }: DoorSwing, eye: Ray, end: Ray): boolean {
  const [px, pz] = pivot;
  const dx = end.x - eye.x;
  const dz = end.z - eye.z;
  const length = dx * dx + dz * dz;
  const along = ((px - eye.x) * dx + (pz - eye.z) * dz) / (length || 1);
  const t = Math.max(0, Math.min(1, along));
  return Math.hypot(eye.x + t * dx - px, eye.z + t * dz - pz) <= width + 0.2;
}

const inBand = (height: number, band: Band) => height >= band[0] && height <= band[1];

function score(swing: DoorSwing, rays: readonly Near[], degrees: number, band: Band): Scored {
  const [lx, lz] = direction(swing, degrees);
  const from = FROM_HINGE * swing.width;
  const to = TO_EDGE * swing.width;
  const bin = (along: number) =>
    Math.min(BINS - 1, Math.floor(((along - from) / (to - from)) * BINS));
  const held = new Array<number>(BINS).fill(0);
  const passed = new Array<number>(BINS).fill(0);
  const count = (bins: number[], along: number) => {
    const k = bin(along);
    bins[k] = (bins[k] ?? 0) + 1;
  };
  for (const ray of rays) {
    const along = ray.bx * lx + ray.bz * lz;
    const across = ray.bx * -lz + ray.bz * lx;
    if (Math.abs(across) <= ray.on && along >= from && along <= to && inBand(ray.endHeight, band)) {
      count(held, along);
      continue;
    }
    const startAcross = ray.ax * -lz + ray.az * lx;
    if (Math.sign(startAcross) === Math.sign(across) || Math.abs(across) <= ray.on + PAST_M)
      continue;
    const t = startAcross / (startAcross - across);
    const startAlong = ray.ax * lx + ray.az * lz;
    const crossAlong = startAlong + t * (along - startAlong);
    const height = ray.eyeHeight + t * (ray.endHeight - ray.eyeHeight);
    if (crossAlong >= from && crossAlong <= to && inBand(height, band)) count(passed, crossAlong);
  }
  const support = held.reduce((sum, n) => sum + n, 0);
  const through = passed.reduce((sum, n) => sum + n, 0);
  const solid = held.filter((n, i) => n > 0 && n >= (passed[i] ?? 0)).length;
  const open = passed.filter((n, i) => n > (held[i] ?? 0)).length;
  return { degrees, support, through, value: support - through, solid, open };
}

function refined(swing: DoorSwing, rays: readonly Near[], degrees: number, band: Band): number {
  const from = FROM_HINGE * swing.width;
  const to = TO_EDGE * swing.width;
  let [lx, lz] = direction(swing, degrees);
  let [mx, mz] = [0, 0];
  for (let round = 0; round < REFINES; round++) {
    const points = rays.filter((ray) => {
      const along = ray.bx * lx + ray.bz * lz;
      const across = (ray.bx - mx) * -lz + (ray.bz - mz) * lx;
      return (
        Math.abs(across) <= ray.on && along >= from && along <= to && inBand(ray.endHeight, band)
      );
    });
    if (points.length < SUPPORT_LEAST) break;
    mx = points.reduce((sum, p) => sum + p.bx, 0) / points.length;
    mz = points.reduce((sum, p) => sum + p.bz, 0) / points.length;
    let xx = 0;
    let xz = 0;
    let zz = 0;
    for (const p of points) {
      xx += (p.bx - mx) ** 2;
      xz += (p.bx - mx) * (p.bz - mz);
      zz += (p.bz - mz) ** 2;
    }
    const axis = 0.5 * Math.atan2(2 * xz, xx - zz);
    const sign = Math.cos(axis) * lx + Math.sin(axis) * lz >= 0 ? 1 : -1;
    [lx, lz] = [sign * Math.cos(axis), sign * Math.sin(axis)];
  }
  const { closed, opened } = swing;
  const angle = toDegrees(
    Math.atan2(lx * opened[0] + lz * opened[1], lx * closed[0] + lz * closed[1]),
  );
  return Math.max(0, Math.min(DOOR_OPEN_DEGREES, angle));
}

export function fitDoor(swing: DoorSwing, { eye, ends }: Rays): DoorFit | null {
  const [px, pz] = swing.pivot;
  if (Math.hypot(eye.x - px, eye.z - pz) > REACH_M) return null;
  const band: Band = [
    swing.bottom + LOW_M,
    Math.min(swing.top - TOP_GAP_M, swing.bottom + HEIGHT_M),
  ];
  const rays: Near[] = ends
    .filter((end) => passesBy(swing, eye, end))
    .map((end) => ({
      ax: eye.x - px,
      az: eye.z - pz,
      bx: end.x - px,
      bz: end.z - pz,
      eyeHeight: eye.height,
      endHeight: end.height,
      on: ON_M + ON_PER_M * Math.hypot(end.x - eye.x, end.z - eye.z),
    }));
  if (rays.length < SUPPORT_LEAST) return null;
  const scored: Scored[] = [];
  for (let degrees = 0; degrees <= DOOR_OPEN_DEGREES; degrees += STEP_DEGREES)
    scored.push(score(swing, rays, degrees, band));
  const best = scored.reduce((a, b) => (b.value > a.value ? b : a));
  if (best.support < SUPPORT_LEAST || best.solid < SOLID_LEAST) return null;
  const rival = scored
    .filter(({ degrees }) => Math.abs(degrees - best.degrees) >= APART_DEGREES)
    .reduce((most, { value }) => Math.max(most, value), 0);
  const covered = best.solid / (best.solid + best.open);
  const clean = best.support / (best.support + best.through);
  const enough = Math.min(1, best.support / SUPPORT_FULL);
  const alone = Math.max(0, Math.min(1, 1 - rival / best.value));
  return {
    openingId: swing.openingId,
    angle: refined(swing, rays, best.degrees, band),
    confidence: covered * clean * enough * (0.5 + 0.5 * alone),
    support: best.support,
    through: best.through,
  };
}

export const fitDoors = (swings: readonly DoorSwing[], rays: Rays): DoorFit[] =>
  swings.flatMap((swing) => fitDoor(swing, rays) ?? []);
