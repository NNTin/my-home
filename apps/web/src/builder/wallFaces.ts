import { pointInPolygon, type ResolvedFinish } from '@my-home/shared';
import type { UvFrame } from './types';
import type { Vec2, Vec3 } from '../geom/types';
import { EPS } from '../geom/plan';
import { bandStops, faceLayers, revealFaces, withStops } from './faceBands';
import type { FaceRun, WallCut, WallFaceShape } from './faceTypes';

export type { FaceBand, FaceRun, WallCut, WallFacePart, WallFaceShape } from './faceTypes';

export interface WallEnd {
  covered?: boolean;
  roomId?: string;
  finish?: ResolvedFinish;
}

export interface WallFacesInput {
  length: number;
  height: number;
  thickness: number;
  cuts: readonly WallCut[];
  chain: readonly Vec2[];
  runs: Record<1 | -1, readonly FaceRun[]>;
  ends: [WallEnd, WallEnd];
  finish: ResolvedFinish;
  cutFinish: ResolvedFinish;
}

const sorted = (values: number[]) =>
  values.sort((a, b) => a - b).filter((v, i, all) => i === 0 || v - all[i - 1]! > EPS);

const area2 = (p: readonly Vec2[]) =>
  p.reduce((sum, [x, y], i) => {
    const [nx, ny] = p[(i + 1) % p.length]!;
    return sum + x * ny - nx * y;
  }, 0);

export function simplify(points: Vec2[]): Vec2[] {
  let result = points;
  for (let changed = true; changed && result.length > 3;) {
    changed = false;
    for (let i = 0; i < result.length; i++) {
      const [ax, ay] = result[(i + result.length - 1) % result.length]!;
      const [bx, by] = result[i]!;
      const [cx, cy] = result[(i + 1) % result.length]!;
      if (Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) < EPS * EPS) {
        result = result.filter((_, j) => j !== i);
        changed = true;
        break;
      }
    }
  }
  return result;
}

export function faceRegions(
  from: number,
  to: number,
  height: number,
  cuts: readonly WallCut[],
  bottom = 0,
): { outline: Vec2[]; holes: Vec2[][] }[] {
  const within = cuts
    .map((c) => ({
      from: Math.max(c.from, from),
      to: Math.min(c.to, to),
      bottom: Math.max(c.bottom, bottom),
      top: Math.min(c.top, height),
    }))
    .filter((c) => c.to - c.from > EPS && c.top - c.bottom > EPS);
  if (within.length === 0) {
    return [
      {
        outline: [
          [from, bottom],
          [to, bottom],
          [to, height],
          [from, height],
        ],
        holes: [],
      },
    ];
  }
  const xs = sorted([from, to, ...within.flatMap((c) => [c.from, c.to])]);
  const ys = sorted([bottom, height, ...within.flatMap((c) => [c.bottom, c.top])]);
  const solid = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return false;
    const x = (xs[i]! + xs[i + 1]!) / 2;
    const y = (ys[j]! + ys[j + 1]!) / 2;
    return !within.some((c) => x > c.from && x < c.to && y > c.bottom && y < c.top);
  };
  const meetsOnlyAtCorner = (i: number, j: number) =>
    solid(i - 1, j - 1) === solid(i, j) &&
    solid(i, j - 1) === solid(i - 1, j) &&
    solid(i, j) !== solid(i, j - 1);
  const splitAt = xs.find(
    (_, i) => i > 0 && i < xs.length - 1 && ys.some((_y, j) => j > 0 && meetsOnlyAtCorner(i, j)),
  );
  if (splitAt !== undefined) {
    return [
      ...faceRegions(from, splitAt, height, cuts, bottom),
      ...faceRegions(splitAt, to, height, cuts, bottom),
    ];
  }
  const key = (i: number, j: number) => i * ys.length + j;
  const next = new Map<number, number[]>();
  const edge = (a: number, b: number) => next.set(a, [...(next.get(a) ?? []), b]);
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < ys.length - 1; j++) {
      if (!solid(i, j)) continue;
      if (!solid(i, j - 1)) edge(key(i, j), key(i + 1, j));
      if (!solid(i + 1, j)) edge(key(i + 1, j), key(i + 1, j + 1));
      if (!solid(i, j + 1)) edge(key(i + 1, j + 1), key(i, j + 1));
      if (!solid(i - 1, j)) edge(key(i, j + 1), key(i, j));
    }
  }
  const loops: Vec2[][] = [];
  for (const start of next.keys()) {
    while (next.get(start)?.length) {
      const loop: Vec2[] = [];
      let at = start;
      do {
        loop.push([xs[Math.floor(at / ys.length)]!, ys[at % ys.length]!]);
        at = next.get(at)!.pop()!;
      } while (at !== start);
      loops.push(simplify(loop));
    }
  }
  const regions = loops
    .filter((l) => area2(l) > 0)
    .map((outline) => ({ outline, holes: [] as Vec2[][] }));
  for (const hole of loops.filter((l) => area2(l) < 0)) {
    const [[ax, ay], [bx, by], [cx, cy]] = [hole[0]!, hole[1]!, hole.at(-1)!];
    const inside: Vec2 = [ax + (bx - ax + cx - ax) * 1e-3, ay + (by - ay + cy - ay) * 1e-3];
    (regions.find((r) => pointInPolygon(inside, r.outline)) ?? regions[0])?.holes.push(hole);
  }
  return regions;
}

function below(points: Vec2[], [ax, ay]: Vec2, [bx, by]: Vec2): Vec2[] {
  const over = ([x, y]: Vec2) => y - (ay + ((by - ay) * (x - ax)) / (bx - ax));
  const out: Vec2[] = [];
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!;
    const [dp, dq] = [over(p), over(q)];
    if (dp <= EPS) out.push(p);
    if ((dp > EPS && dq < -EPS) || (dp < -EPS && dq > EPS)) {
      const t = dp / (dp - dq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  });
  return out;
}

function trimmed(points: Vec2[], chain: readonly Vec2[]): Vec2[] {
  let result = points;
  for (let i = 0; i + 1 < chain.length && result.length >= 3; i++) {
    if (chain[i + 1]![0] - chain[i]![0] > EPS) result = below(result, chain[i]!, chain[i + 1]!);
  }
  return result.length >= 3 ? simplify(result) : [];
}

function chainAt(chain: readonly Vec2[], x: number): number {
  for (let i = 0; i + 1 < chain.length; i++) {
    const [[x0, y0], [x1, y1]] = [chain[i]!, chain[i + 1]!];
    if (x <= x1 + EPS) return x1 - x0 < EPS ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return chain.at(-1)![1];
}

export function wallFaceShapes(wall: WallFacesInput): WallFaceShape[] {
  const { length, height, thickness, chain, runs } = wall;
  const half = thickness / 2;
  const flat = chain.every(([, y]) => y >= height - EPS);
  const cuts = wall.cuts
    .map((c) => ({
      ...c,
      from: Math.max(c.from, 0),
      to: Math.min(c.to, length),
      bottom: Math.max(c.bottom, 0),
      top: Math.min(c.top, height),
    }))
    .filter((c) => c.to - c.from > EPS && c.top - c.bottom > EPS);
  const faces: WallFaceShape[] = [];
  const room = (r: { roomId?: string }) => (r.roomId !== undefined ? { roomId: r.roomId } : {});

  for (const side of [1, -1] as const) {
    const lift = (loop: Vec2[]): Vec3[] => {
      const points = loop.map(([x, y]): Vec3 => [x, y, side * half]);
      return side > 0 ? points : points.reverse();
    };
    let n = 0;
    const stops = bandStops(runs[side], height);
    for (const { run, bottom, top, finish } of faceLayers(runs[side], height)) {
      for (const region of faceRegions(run.from, run.to, top, cuts, bottom)) {
        const outline = flat ? region.outline : trimmed(region.outline, chain);
        if (outline.length < 3) continue;
        const holes = region.holes
          .map((h) => (flat ? h : trimmed(h, chain)))
          .filter((h) => h.length >= 3);
        faces.push({
          id: `${side > 0 ? 'front' : 'back'}-${n++}`,
          part: side > 0 ? 'front' : 'back',
          ...room(run),
          finish,
          outline: lift(withStops(outline, stops)),
          holes: holes.map(lift),
        });
      }
    }
  }

  const open = cuts.filter((c) => c.top >= height - EPS);
  const stops = (side: 1 | -1, from: number, to: number) =>
    runs[side].map((r) => r.from).filter((x) => x > from + EPS && x < to - EPS);
  let tops = 0;
  for (let i = 0; i + 1 < chain.length; i++) {
    const [[x0, y0], [x1, y1]] = [chain[i]!, chain[i + 1]!];
    if (x1 - x0 < EPS || Math.max(y0, y1) < EPS) continue;
    const edges = sorted([x0, x1, ...open.flatMap((c) => [c.from, c.to])]).filter(
      (x) => x >= x0 - EPS && x <= x1 + EPS,
    );
    for (let k = 0; k + 1 < edges.length; k++) {
      const [from, to] = [edges[k]!, edges[k + 1]!];
      const mid = (from + to) / 2;
      if (open.some((c) => mid > c.from && mid < c.to)) continue;
      const y = (x: number) => Math.max(0, x === x0 ? y0 : x === x1 ? y1 : chainAt(chain, x));
      faces.push({
        id: `top-${tops++}`,
        part: 'top',
        finish: wall.cutFinish,
        outline: [
          ...[from, ...stops(1, from, to), to].map((x): Vec3 => [x, y(x), half]),
          ...[to, ...stops(-1, from, to).reverse(), from].map((x): Vec3 => [x, y(x), -half]),
        ],
        holes: [],
      });
    }
  }

  ([0, 1] as const).forEach((which) => {
    const x = which === 0 ? 0 : length;
    const top = Math.min(height, chainAt(chain, x));
    const end = wall.ends[which];
    if (end.covered || top < EPS) return;
    if (cuts.some((c) => (which === 0 ? c.from < EPS : c.to > length - EPS))) return;
    const outline: Vec3[] = [
      [x, 0, -half],
      [x, 0, half],
      [x, top, half],
      [x, top, -half],
    ];
    faces.push({
      id: which === 0 ? 'start' : 'end',
      part: 'end',
      ...room(end),
      finish: end.finish ?? wall.finish,
      outline: which === 0 ? outline : outline.reverse(),
      holes: [],
    });
  });

  faces.push(...revealFaces(cuts, { length, height, half, runs }));
  return faces;
}

export const wallUv = (start: Vec3, [dx, dz]: Vec2): UvFrame => ({
  origin: start,
  u: [dx, 0, dz],
  v: [0, 1, 0],
});

export const withFaceApartment = <T extends { apartmentId?: string }>(
  wall: T,
  rooms: readonly { id: string; apartmentId?: string | undefined }[],
  roomId: string | undefined,
): T => {
  const room = rooms.find((r) => r.id === roomId);
  if (!room) return wall;
  const face: T = { ...wall };
  if (room.apartmentId === undefined) delete face.apartmentId;
  else face.apartmentId = room.apartmentId;
  return face;
};
