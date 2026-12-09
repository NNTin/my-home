import { pointInPolygon, type Vec2 } from '@my-home/shared';
import { CUBE_SIZE } from '../hands/room';
import type { HomeSolids, Solid, SolidKind } from './home-scene';
import type { PlanPoint } from './match';

export const CUBE_RADIUS = 0.17;
const STEP_M = 0.06;
const STEP_OVER_M = 0.05;
const SLACK_M = 0.002;
const ROUNDS = 4;
const SPOT_STEP_M = 0.1;
const SPOT_REACH_M = 2;

export interface Obstacle {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  kind: SolidKind;
}

export interface Blockers {
  edges: Obstacle[];
  solids: { polygon: Vec2[]; kind: SolidKind }[];
}

export interface Move extends PlanPoint {
  blocked: SolidKind | null;
}

const inTheWay = ({ bottom, top }: Solid) => top > STEP_OVER_M && bottom < CUBE_SIZE;

export function blockersOf({ walls, items, barriers }: HomeSolids): Blockers {
  const solids = [...walls, ...barriers, ...items].filter(inTheWay);
  return {
    solids: solids.map(({ polygon, kind }) => ({ polygon, kind })),
    edges: solids.flatMap(({ polygon, kind }) =>
      polygon.map(([ax, az], index) => {
        const [bx, bz] = polygon[(index + 1) % polygon.length] ?? [ax, az];
        return { ax, az, bx, bz, kind };
      }),
    ),
  };
}

function nearest(edge: Obstacle, p: PlanPoint): PlanPoint {
  const dx = edge.bx - edge.ax;
  const dz = edge.bz - edge.az;
  const along = ((p.x - edge.ax) * dx + (p.z - edge.az) * dz) / (dx * dx + dz * dz || 1);
  const u = Math.max(0, Math.min(1, along));
  return { x: edge.ax + u * dx, z: edge.az + u * dz };
}

function closest(blockers: Blockers, p: PlanPoint) {
  let found: { at: PlanPoint; distance: number; kind: SolidKind } | null = null;
  for (const edge of blockers.edges) {
    const at = nearest(edge, p);
    const distance = Math.hypot(p.x - at.x, p.z - at.z);
    if (!found || distance < found.distance) found = { at, distance, kind: edge.kind };
  }
  return found;
}

function pushedOut(blockers: Blockers, wanted: PlanPoint): Move | null {
  let p = wanted;
  let blocked: SolidKind | null = null;
  for (let round = 0; round < ROUNDS; round++) {
    const hit = closest(blockers, p);
    if (!hit || hit.distance >= CUBE_RADIUS - SLACK_M) return { ...p, blocked };
    if (hit.distance < 1e-6) return null;
    blocked ??= hit.kind;
    const out = CUBE_RADIUS / hit.distance;
    p = { x: hit.at.x + (p.x - hit.at.x) * out, z: hit.at.z + (p.z - hit.at.z) * out };
  }
  const left = closest(blockers, p);
  return left && left.distance < CUBE_RADIUS - SLACK_M ? null : { ...p, blocked };
}

export function moveCube(blockers: Blockers, from: PlanPoint, to: PlanPoint): Move {
  let at: PlanPoint = { x: from.x, z: from.z };
  let blocked: SolidKind | null = null;
  const most = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / STEP_M) * 2 + 1;
  for (let step = 0; step < most; step++) {
    const left = Math.hypot(to.x - at.x, to.z - at.z);
    if (left < 1e-4) break;
    const share = Math.min(1, STEP_M / left);
    const next = pushedOut(blockers, {
      x: at.x + (to.x - at.x) * share,
      z: at.z + (to.z - at.z) * share,
    });
    if (!next) return { ...at, blocked: blocked ?? closest(blockers, at)?.kind ?? 'wall' };
    blocked ??= next.blocked;
    if (Math.hypot(next.x - at.x, next.z - at.z) < 1e-4) break;
    at = { x: next.x, z: next.z };
  }
  return { ...at, blocked };
}

export function isFree(blockers: Blockers, p: PlanPoint): boolean {
  if (blockers.solids.some(({ polygon }) => pointInPolygon([p.x, p.z], polygon))) return false;
  const hit = closest(blockers, p);
  return !hit || hit.distance >= CUBE_RADIUS - SLACK_M;
}

export function freeSpot(blockers: Blockers, wanted: PlanPoint): PlanPoint {
  if (isFree(blockers, wanted)) return wanted;
  for (let reach = SPOT_STEP_M; reach <= SPOT_REACH_M; reach += SPOT_STEP_M)
    for (let turn = 0; turn < 16; turn++) {
      const angle = (turn / 16) * Math.PI * 2;
      const p = { x: wanted.x + Math.cos(angle) * reach, z: wanted.z + Math.sin(angle) * reach };
      if (isFree(blockers, p)) return p;
    }
  return wanted;
}
