import type { HomeModel, Opening, ResolvedFinish, Wall } from '@my-home/shared';
import { EPS, toVec2 } from '../geom/plan';
import type { Vec2 } from '../geom/types';
import { pointInWalls } from './pillars';
import type { WallEnd } from './wallFaces';

const PARALLEL = 1e-2;
const cross = ([ax, az]: Vec2, [bx, bz]: Vec2) => ax * bz - az * bx;
const dot = ([ax, az]: Vec2, [bx, bz]: Vec2) => ax * bx + az * bz;
const near = ([ax, az]: Vec2, [bx, bz]: Vec2) => Math.hypot(ax - bx, az - bz) < EPS;

export interface WallJoin {
  before: number;
  after: number;
}

function axis(wall: Wall) {
  const [start, end] = [toVec2(wall.start), toVec2(wall.end)];
  const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const dir: Vec2 = [(end[0] - start[0]) / length, (end[1] - start[1]) / length];
  return { start, end, dir };
}

function reach(wall: Wall, at: Vec2, out: Vec2, walls: readonly Wall[]): number {
  const others = walls.filter(
    (w) =>
      w !== wall &&
      w.levelId === wall.levelId &&
      (near(toVec2(w.start), at) || near(toVec2(w.end), at)),
  );
  const [other] = others;
  if (others.length !== 1 || !other) return 0;
  const o = axis(other);
  const away: Vec2 = near(o.start, at) ? o.dir : [-o.dir[0], -o.dir[1]];
  const sin = cross(out, away);
  if (Math.abs(sin) < PARALLEL) return 0;
  const rest = walls.filter((w) => w !== other);
  if (pointInWalls(rest, at, wall.levelId, wall)) return 0;
  const side = (n: Vec2, from: Vec2) => (dot(n, from) > 0 ? -1 : 1);
  const back: Vec2 = [-out[0], -out[1]];
  const own: Vec2 = [-out[1], out[0]];
  const its: Vec2 = [-away[1], away[0]];
  const [ownHalf, itsHalf] = [wall.thickness.value / 2, other.thickness.value / 2];
  const ownFace: Vec2 = [own[0] * ownHalf * side(own, away), own[1] * ownHalf * side(own, away)];
  const itsFace: Vec2 = [its[0] * itsHalf * side(its, back), its[1] * itsHalf * side(its, back)];
  const s = (cross(itsFace, away) - cross(ownFace, away)) / sin;
  return Math.max(0, Math.min(s, 2 * Math.max(ownHalf, itsHalf)));
}

export function wallJoins(walls: readonly Wall[]): Map<string, WallJoin> {
  const joins = new Map<string, WallJoin>();
  for (const wall of walls) {
    const { start, end, dir } = axis(wall);
    const before = reach(wall, start, [-dir[0], -dir[1]], walls);
    const after = reach(wall, end, dir, walls);
    if (before > 0 || after > 0) joins.set(wall.id, { before, after });
  }
  return joins;
}

const moved = (p: Wall['start'], [dx, dz]: Vec2, by: number): Wall['start'] => ({
  x: { ...p.x, value: p.x.value + dx * by },
  z: { ...p.z, value: p.z.value + dz * by },
});

export function joinedWalls(model: HomeModel) {
  const { walls, openings } = model;
  const joins = wallJoins(walls);
  const joined = walls.map((wall) => {
    const join = joins.get(wall.id);
    if (!join) return wall;
    const { dir } = axis(wall);
    return {
      ...wall,
      start: moved(wall.start, dir, -join.before),
      end: moved(wall.end, dir, join.after),
    };
  });
  const shifted = openings.map((o) => {
    const before = joins.get(o.wallId)?.before ?? 0;
    return before > 0 ? { ...o, offset: { ...o.offset, value: o.offset.value + before } } : o;
  });
  const byWall = new Map<string, Opening[]>();
  for (const o of shifted) byWall.set(o.wallId, [...(byWall.get(o.wallId) ?? []), o]);
  const home: HomeModel = { ...model, walls: joined, openings: shifted };
  return { walls: joined, openings: shifted, byWall, joins, model: home };
}

export function closedEnds(
  join: WallJoin | undefined,
  ends: readonly [WallEnd, WallEnd],
  cutFinish?: ResolvedFinish,
): [WallEnd, WallEnd] {
  const end = (reached: number, probed: WallEnd): WallEnd =>
    reached > 0 ? { covered: true } : cutFinish ? { finish: cutFinish } : probed;
  return [end(join?.before ?? 0, ends[0]), end(join?.after ?? 0, ends[1])];
}
