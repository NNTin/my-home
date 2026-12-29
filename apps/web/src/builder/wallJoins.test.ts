import { doorSwing, HomeModel, LevelId, pointInPolygon, WallId, type Wall } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import type { Box, Vec2 } from '../geom/types';
import { toVec2 } from '../geom/plan';
import { buildHome } from './buildHome';
import { joinedWalls, wallJoins } from './wallJoins';
import type { WallSegment } from './wallTypes';

const home = () => HomeModel.parse(structuredClone(realHomeJson));
const dim = (value: number) => ({ value, source: 'mock' as const });
const wall = (id: string, [ax, az]: Vec2, [bx, bz]: Vec2, thickness = 0.12): Wall => ({
  id: WallId.parse(id),
  levelId: LevelId.parse('l'),
  kind: 'interior',
  start: { x: dim(ax), z: dim(az) },
  end: { x: dim(bx), z: dim(bz) },
  thickness: dim(thickness),
  height: dim(2.5),
});

describe('wallJoins', () => {
  it('reaches both ends of an L corner on to where their outer faces meet', () => {
    const joins = wallJoins([wall('a', [0, 0], [4, 0], 0.12), wall('b', [4, 0], [4, 3], 0.36)]);
    expect(joins.get('a')?.after).toBeCloseTo(0.18);
    expect(joins.get('a')?.before).toBe(0);
    expect(joins.get('b')?.before).toBeCloseTo(0.06);
    expect(joins.get('b')?.after).toBe(0);
  });

  it('reaches an L corner at another angle to the meeting of its outer faces', () => {
    const [c, s] = [Math.cos(Math.PI / 3), Math.sin(Math.PI / 3)];
    const joins = wallJoins([wall('a', [0, 0], [4, 0]), wall('b', [4, 0], [4 - 3 * c, 3 * s])]);
    const reach = 0.06 / Math.tan(Math.PI / 6);
    expect(joins.get('a')?.after).toBeCloseTo(reach);
    expect(joins.get('b')?.before).toBeCloseTo(reach);
  });

  it('leaves a T-junction, a three-way corner and a straight run as they are', () => {
    const through = wall('through', [0, 0], [4, 0]);
    expect(wallJoins([through, wall('stem', [2, 0], [2, 3])]).size).toBe(0);
    const three = [wall('a', [0, 0], [2, 0]), wall('b', [2, 0], [4, 0]), wall('c', [2, 0], [2, 3])];
    expect(wallJoins(three).size).toBe(0);
    expect(wallJoins([wall('a', [0, 0], [2, 0]), wall('b', [2, 0], [4, 0])]).size).toBe(0);
  });

  it('keeps each opening where it is on a wall that reaches back past its start', () => {
    const model = home();
    const { walls, openings, joins } = joinedWalls(model);
    for (const [id, join] of joins) {
      const [before, after] = [model.walls, walls].map((all) => all.find((w) => w.id === id));
      if (!before || !after) throw new Error(`${id} is not a wall`);
      const [s0, s1] = [toVec2(before.start), toVec2(after.start)];
      expect(Math.hypot(s1[0] - s0[0], s1[1] - s0[1])).toBeCloseTo(join.before);
      for (const o of openings.filter((o) => o.wallId === id)) {
        const old = model.openings.find((p) => p.id === o.id);
        expect(o.offset.value - (old?.offset.value ?? NaN)).toBeCloseTo(join.before);
      }
    }
  });
});

describe('doors on a wall that reaches back past its start', () => {
  it('swing where the model has them', () => {
    const model = home();
    const { joins } = joinedWalls(model);
    const doors = model.openings.filter((o) => o.type === 'door');
    const params = { leaf: 'solid' };
    const scene = buildHome(model, new Map(doors.map((o) => [o.id, params])));
    const swingOf = (o: (typeof doors)[number]) => doorSwing(model, o, [{ useId: o.id, params }]);
    const moved = doors.filter((o) => (joins.get(o.wallId)?.before ?? 0) > 0 && swingOf(o));
    expect(moved.length).toBeGreaterThan(0);
    for (const o of doors) {
      const swing = scene.openings.find((d) => d.id === o.id)?.swing;
      const want = swingOf(o);
      expect(swing === undefined, o.id).toBe(want === undefined);
      if (!swing || !want) continue;
      for (const key of ['pivot', 'closed', 'opened'] as const)
        swing[key].forEach((v, i) =>
          expect(v, `${o.id} ${key}`).toBeCloseTo(want[key][i] ?? NaN, 9),
        );
      expect({ ...swing, pivot: 0, closed: 0, opened: 0 }).toEqual({
        ...want,
        pivot: 0,
        closed: 0,
        opened: 0,
      });
    }
  });
});

describe('the souterrain', () => {
  it('keeps its measured walls and their openings exactly as home.json has them', () => {
    const model = home();
    const own = (id: string) => model.walls.find((w) => w.id === id)?.levelId === 'souterrain';
    const { walls, openings, joins } = joinedWalls(model);
    expect([...joins.keys()].filter(own)).toEqual([]);
    model.walls.forEach((w, i) => w.levelId === 'souterrain' && expect(walls[i]).toBe(w));
    model.openings.forEach((o, i) => own(o.wallId) && expect(openings[i]).toBe(o));
  });
});

const inBox = (box: WallSegment, [x, z]: Vec2, y: number, slack = 1e-3) => {
  const [cx, cy, cz] = box.center;
  const [u, w] = [Math.cos(box.rotationY), -Math.sin(box.rotationY)];
  const along = (x - cx) * u + (z - cz) * w;
  const across = -(x - cx) * w + (z - cz) * u;
  const [sx, sy, sz] = box.size;
  const inside =
    Math.abs(along) <= sx / 2 + slack &&
    Math.abs(across) <= sz / 2 + slack &&
    Math.abs(y - cy) <= sy / 2 + slack;
  if (!inside || !box.outline) return inside;
  const edge = sx / 2 - 1e-4;
  const a = Math.max(-edge, Math.min(edge, along));
  return pointInPolygon([a, y - cy - slack], box.outline);
};

describe('every wall junction on every level', () => {
  const model = home();
  const scene = buildHome(model);
  const SAMPLES = 24;
  const NEAR = 0.1;
  const EDGE = 0.005;

  for (const level of model.levels) {
    it(`closes on the ${level.id}: each wall end is covered by another wall or its own end face`, () => {
      const base = level.elevation.value;
      const walls = model.walls.filter((w) => w.levelId === level.id);
      const gaps: string[] = [];
      for (const w of walls) {
        const boxes = scene.walls.filter((b) => b.wallId === w.id);
        const others = scene.walls.filter((b) => b.levelId === level.id && b.wallId !== w.id);
        const [sx, sz] = toVec2(w.start);
        const [ex, ez] = toVec2(w.end);
        const length = Math.hypot(ex - sx, ez - sz);
        const [dx, dz] = [(ex - sx) / length, (ez - sz) / length];
        const alongOf = (b: Box) => (b.center[0] - sx) * dx + (b.center[2] - sz) * dz;
        const reach = (sign: 1 | -1) =>
          Math.max(...boxes.map((b) => sign * alongOf(b) + b.size[0] / 2));
        const half = w.thickness.value / 2;
        const heights = [0.05, 0.5, 1, 2].filter((y) => y < w.height.value - 0.05);
        for (const [name, sign, at] of [
          ['start', -1, 0],
          ['end', 1, length],
        ] as const) {
          const end = sign > 0 ? reach(1) : -reach(-1);
          const drawn = scene.wallFaces.some((f) => f.id === `${w.id}/${name}`);
          const covered = (past: number, k: number, y: number) => {
            const across = -half + EDGE + (2 * (half - EDGE) * k) / SAMPLES;
            const t = end + sign * past;
            const p: Vec2 = [sx + dx * t - dz * across, sz + dz * t + dx * across];
            return (past < 0 ? boxes : others).some((b) => inBox(b, p, base + y));
          };
          const samples = (past: number, y: number) =>
            Array.from({ length: SAMPLES + 1 }, (_, k) => covered(past, k, y));
          for (const y of heights) {
            if (!samples(-0.01, y).every(Boolean)) continue;
            const flush = samples(0, y);
            if (!drawn && !flush.every(Boolean)) gaps.push(`${w.id}.${name} open at ${y}`);
            if (!flush.some(Boolean) && samples(NEAR, y).some(Boolean))
              gaps.push(`${w.id}.${name} stops short at ${y}`);
          }
          expect(Math.abs(end - at)).toBeLessThan(0.5);
        }
      }
      expect(gaps).toEqual([]);
    });
  }

  it('draws no end face where an L corner closes, so the outer faces meet at its edge', () => {
    const joins = wallJoins(model.walls);
    expect(joins.size).toBeGreaterThan(0);
    for (const [id, join] of joins) {
      const ends = scene.wallFaces.filter((f) => f.wallId === id && f.part === 'end');
      if (join.before > 0) expect(ends.map((f) => f.id)).not.toContain(`${id}/start`);
      if (join.after > 0) expect(ends.map((f) => f.id)).not.toContain(`${id}/end`);
    }
  });
});
