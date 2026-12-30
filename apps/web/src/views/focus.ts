import { pointInPolygon, resolveFinish, solidWalls, type HomeModel } from '@my-home/shared';
import { buildHome, type HomeScene, type PieceOverrides } from '../builder/buildHome';
import { sheet } from '../catalog/parts';
import type { Part } from '../catalog/types';
import { toOutline } from '../geom/plan';
import type { Box, Vec2, Vec3 } from '../geom/types';
import { CUTAWAY_SIDE, levelBox } from './named';

export const FOCUS_HEIGHT = { front: 0.9, inner: 1.2 } as const;
export const FOCUS_CUT = resolveFinish(undefined, { finish: 'paint.plain', tint: '#dedbd4' });

const STUB = 0.02;
const OUTSIDE_PROBE = 0.1;
const STANDING = 0.05;
const WALL_REACH = 0.15;

type Walls = Pick<HomeModel, 'walls' | 'building' | 'levels' | 'pillars'>;

export function focusWallTops(
  model: Walls,
  levelId: string,
  side: Vec2 = CUTAWAY_SIDE,
): Map<string, number> {
  const plan = toOutline(model.building.footprint);
  const tops = new Map<string, number>();
  for (const wall of solidWalls(model)) {
    if (wall.levelId !== levelId) continue;
    const [sx, sz, ex, ez] = [
      wall.start.x.value,
      wall.start.z.value,
      wall.end.x.value,
      wall.end.z.value,
    ];
    const length = Math.hypot(ex - sx, ez - sz) || 1;
    const normal: Vec2 = [-(ez - sz) / length, (ex - sx) / length];
    const reach = wall.thickness.value / 2 + OUTSIDE_PROBE;
    const outside = ([1, -1] as const).filter(
      (side) =>
        !pointInPolygon(
          [(sx + ex) / 2 + normal[0] * side * reach, (sz + ez) / 2 + normal[1] * side * reach],
          plan,
        ),
    );
    const facing =
      wall.kind === 'exterior' && outside.length === 1
        ? outside[0]! * (normal[0] * side[0] + normal[1] * side[1])
        : undefined;
    tops.set(
      wall.id,
      facing === undefined
        ? Math.min(FOCUS_HEIGHT.inner, wall.height.value)
        : facing > 1e-6
          ? Math.min(FOCUS_HEIGHT.front, wall.height.value)
          : wall.height.value,
    );
  }
  return tops;
}

function below(profile: readonly Vec2[], limit: number): Vec2[] {
  const out: Vec2[] = [];
  profile.forEach((p, i) => {
    const q = profile[(i + 1) % profile.length]!;
    if (p[1] <= limit) out.push(p);
    if (p[1] <= limit !== q[1] <= limit) {
      const t = (limit - p[1]) / (q[1] - p[1]);
      out.push([p[0] + (q[0] - p[0]) * t, limit]);
    }
  });
  return out;
}

const chunks = <T>(list: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, r) =>
    list.slice(r * size, (r + 1) * size),
  );

function clipSheet(part: Extract<Part, { shape: 'sheet' }>, top: number): Part[] {
  const { columns, center } = part;
  const rows = chunks(
    part.points.map(([x, y, z]): Vec3 => [x + center[0], y + center[1], z + center[2]]),
    columns,
  );
  const uvRows = chunks(part.uvs, columns);
  const first = rows.findIndex((row) => row.every((p) => p[1] <= top));
  if (first === 0) return [part];
  const [above, below, uvAbove, uvBelow] = [
    rows[first - 1],
    rows[first],
    uvRows[first - 1],
    uvRows[first],
  ];
  if (first < 0 || !above || !below || !uvAbove || !uvBelow) return [];
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const cut = above.map((p, c) => {
    const q = below[c] ?? p;
    const t = p[1] === q[1] ? 0 : Math.min(1, Math.max(0, (top - q[1]) / (p[1] - q[1])));
    const none: Vec2 = [0, 0];
    const [a, b] = [uvAbove[c] ?? none, uvBelow[c] ?? none];
    return {
      point: [lerp(q[0], p[0], t), lerp(q[1], p[1], t), lerp(q[2], p[2], t)] as Vec3,
      uv: [lerp(b[0], a[0], t), lerp(b[1], a[1], t)] as Vec2,
    };
  });
  return [
    sheet(
      [cut.map((k) => k.point), ...rows.slice(first)],
      [cut.map((k) => k.uv), ...uvRows.slice(first)],
      part.color,
      part.role,
      part.material,
    ),
  ];
}

export function clipParts(parts: readonly Part[], top: number): Part[] {
  return parts.flatMap((part): Part[] => {
    const [cx, cy, cz] = part.center;
    if (part.rotationX || part.shape === 'lathe') return cy <= top ? [part] : [];
    if (part.shape === 'sheet') return clipSheet(part, top);
    if (part.shape === 'extrude') {
      const limit = top - cy;
      const ys = part.profile.map((p) => p[1]);
      if (Math.max(...ys) <= limit) return [part];
      if (Math.min(...ys) >= limit - STUB) return [];
      return [{ ...part, profile: below(part.profile, limit) }];
    }
    const [sx, sy, sz] = part.size;
    const low = cy - sy / 2;
    if (low + sy <= top) return [part];
    if (low >= top - STUB) return [];
    const height = top - low;
    return [{ ...part, center: [cx, low + height / 2, cz], size: [sx, height, sz] }];
  });
}

export function clipBox<T extends Box>(box: T, top: number): T[] {
  const [cx, cy, cz] = box.center;
  const [sx, sy, sz] = box.size;
  const low = cy - sy / 2;
  if (low + sy <= top) return [box];
  if (low >= top - STUB) return [];
  const height = top - low;
  return [{ ...box, center: [cx, low + height / 2, cz], size: [sx, height, sz] }];
}

export interface FocusItem {
  position: Vec3;
  size: { width: number; depth: number };
  mounting?: 'wall' | 'ceiling';
}

export interface CutawayFocus {
  scene: HomeScene;
  shows(item: FocusItem): boolean;
}

function distanceTo([px, pz]: Vec2, [ax, az]: Vec2, [bx, bz]: Vec2): number {
  const [dx, dz] = [bx - ax, bz - az];
  const span = dx * dx + dz * dz;
  const t = span > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / span)) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

export function cutawayFocus(
  model: HomeModel,
  overrides: PieceOverrides | undefined,
  scene: HomeScene,
  levelId: string,
  side: Vec2 = CUTAWAY_SIDE,
): CutawayFocus {
  const tops = focusWallTops(model, levelId, side);
  const cut = buildHome(model, overrides, { tops, finish: FOCUS_CUT });
  const base = scene.levels.find((l) => l.id === levelId)?.elevation ?? 0;
  const topOf = (wallId: string) => base + (tops.get(wallId) ?? Infinity);
  const box = levelBox(scene, levelId);
  const walls = solidWalls(model)
    .filter((w) => w.levelId === levelId)
    .map((w) => ({
      start: [w.start.x.value, w.start.z.value] as Vec2,
      end: [w.end.x.value, w.end.z.value] as Vec2,
      half: w.thickness.value / 2,
      top: topOf(w.id),
    }));
  return {
    scene: {
      ...scene,
      walls: cut.walls,
      wallFaces: cut.wallFaces,
      openings: scene.openings.flatMap((o) => {
        if (o.levelId !== levelId) return [o];
        const parts = clipParts(o.parts, topOf(o.wallId) - o.center[1]);
        return parts.length === o.parts.length && parts.every((p, i) => p === o.parts[i])
          ? [o]
          : parts.length > 0
            ? [{ ...o, parts }]
            : [];
      }),
      doorReveals: scene.doorReveals.map((d) =>
        d.levelId === levelId
          ? { ...d, parts: d.parts.flatMap((p) => clipBox(p, topOf(d.wallId))) }
          : d,
      ),
      fences: [],
      outbuildings: [],
    },
    shows({ position: [x, y, z], size, mounting }) {
      if (!box || mounting === 'ceiling') return false;
      if (x < box.min[0] || x > box.max[0] || z < box.min[2] || z > box.max[2]) return false;
      if (y < box.min[1] - STANDING || y > box.max[1]) return false;
      if (mounting !== 'wall') return true;
      const reach = Math.max(size.width, size.depth) / 2 + WALL_REACH;
      return walls.some(
        (w) => w.top >= y - STANDING && distanceTo([x, z], w.start, w.end) <= w.half + reach,
      );
    },
  };
}
