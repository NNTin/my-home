import { rotate, type HomeModel } from '@my-home/shared';
import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { mockHome } from '../../test/fixtures';
import { distanceAt, distanceField } from './field';
import {
  afterReset,
  applyCorrection,
  between,
  corrected,
  headingOf,
  priorFrom,
  toHome,
  toXr,
  type Correction,
} from './frame';
import { locateMap, nearestKnown, type Segment } from './map';
import {
  STRICT,
  TOLERANT,
  TOLERANT_DISTINCT_M,
  TOLERANT_DISTINCT_RAD,
  WIDE_WINDOW,
  coarseToFine,
  credit,
  distinctBest,
  CHECK_WINDOW,
  FIX_WINDOW,
  KEEP_SHARE,
  corrects,
  margin,
  refine,
  runToEnd,
  search,
  sample,
  shareOf,
  stepWithin,
  type PlanPoint,
} from './match';
import { thin, wallPoints } from './points';

const DEG = Math.PI / 180;

describe('the plan transform', () => {
  it('puts the camera on the figure, looking its way', () => {
    const figure = { x: 3, z: -2, y: -1.2, yaw: 0.7 };
    const camera = { x: 0.4, z: 0.1, forwardX: -Math.sin(-0.3), forwardZ: -Math.cos(-0.3) };
    const t = priorFrom(figure, camera, 0.05);
    const at = toHome(t, camera.x, 1.5, camera.z);
    expect(at.x).toBeCloseTo(3);
    expect(at.z).toBeCloseTo(-2);
    expect(at.y).toBeCloseTo(1.5 - 1.2 - 0.05);
    const ahead = toHome(t, camera.x + camera.forwardX, 0, camera.z + camera.forwardZ);
    expect(headingOf(ahead.x - at.x, ahead.z - at.z)).toBeCloseTo(0.7);
  });

  it('goes there and back', () => {
    const t = { yaw: 2.9, tx: -4, tz: 7, ty: -1 };
    const back = toXr(t, ...(Object.values(toHome(t, 1, 2, 3)) as [number, number, number]));
    expect([back.x, back.y, back.z].map((v) => +v.toFixed(9))).toEqual([1, 2, 3]);
  });

  it('keeps the model in place across a reset that names the new origin', () => {
    const t = { yaw: 0.9, tx: 2, tz: -1, ty: -0.4 };
    const origin = { x: 0.3, y: 0.02, z: -0.5, yaw: 0.25 };
    const after = afterReset(t, origin);
    const pNew = { x: 1.2, y: 1.1, z: -2 };
    const [ox, oz] = rotate([pNew.x, pNew.z], origin.yaw);
    const pOld = { x: ox + origin.x, y: pNew.y + origin.y, z: oz + origin.z };
    const before = toHome(t, pOld.x, pOld.y, pOld.z);
    const now = toHome(after, pNew.x, pNew.y, pNew.z);
    expect(now.x).toBeCloseTo(before.x);
    expect(now.y).toBeCloseTo(before.y);
    expect(now.z).toBeCloseTo(before.z);
  });

  it('applies a correction to the transform as it does to the points', () => {
    const t = { yaw: 0.4, tx: 1, tz: -2, ty: 0 };
    const c: Correction = { dx: 0.2, dz: -0.1, dyaw: 0.05, pivotX: 2, pivotZ: 1 };
    const p = toHome(t, 0.5, 0, -1.5);
    const expected = applyCorrection(c, p.x, p.z);
    const after = toHome(corrected(t, c), 0.5, 0, -1.5);
    expect(after.x).toBeCloseTo(expected.x);
    expect(after.z).toBeCloseTo(expected.z);
    expect(between(t, corrected(t, c), 0, 0).turnRad).toBeCloseTo(0.05);
  });
});

describe('wall points from depth', () => {
  it('finds a wall 2 m ahead and keeps only the band above the floor', () => {
    const lens = new PerspectiveCamera(60, 0.5, 0.1, 100);
    lens.position.set(0, 1.4, 0);
    lens.updateMatrixWorld();
    const points = wallPoints(
      { width: 40, height: 80, depthAt: () => 2 },
      lens.projectionMatrix.elements,
      lens.matrixWorld.elements,
      0,
      2,
    );
    expect(points.length).toBeGreaterThan(50);
    for (const p of points) {
      expect(p.z).toBeCloseTo(-2);
      expect(p.y).toBeGreaterThanOrEqual(0.3);
      expect(p.y).toBeLessThanOrEqual(2);
    }
    expect(thin(points).length).toBeLessThanOrEqual(points.length);
  });

  it('drops reads that are missing, too near or too far', () => {
    const lens = new PerspectiveCamera(60, 0.5, 0.1, 100);
    lens.position.set(0, 1.4, 0);
    lens.updateMatrixWorld();
    for (const read of [null, 0.2, 9, Number.NaN])
      expect(
        wallPoints(
          { width: 20, height: 40, depthAt: () => read },
          lens.projectionMatrix.elements,
          lens.matrixWorld.elements,
          0,
        ),
      ).toEqual([]);
  });
});

describe('the map', () => {
  const home: HomeModel = mockHome;

  it('has both faces of the level walls, cut at openings, and other levels outside only', () => {
    const level = locateMap(home, 'souterrain');
    const outside = locateMap(home, undefined);
    expect(level.segments.length).toBeGreaterThan(outside.segments.length);
    const souterrainWalls = home.walls.filter((w) => w.levelId === 'souterrain').length;
    expect(level.segments.length).toBeGreaterThanOrEqual(souterrainWalls * 2);
    const wall = home.walls.find((w) => home.openings.some((o) => o.wallId === w.id))!;
    const opening = home.openings.find((o) => o.wallId === wall.id)!;
    const t = opening.offset.value + opening.width.value / 2;
    const length = Math.hypot(
      wall.end.x.value - wall.start.x.value,
      wall.end.z.value - wall.start.z.value,
    );
    const mx = wall.start.x.value + ((wall.end.x.value - wall.start.x.value) * t) / length;
    const mz = wall.start.z.value + ((wall.end.z.value - wall.start.z.value) * t) / length;
    const field = distanceField(locateMap(home, wall.levelId).segments);
    expect(distanceAt(field, mx, mz)).toBeGreaterThan(wall.thickness.value / 2 - 0.03);
    expect(level.known.length).toBeGreaterThan(4);
  });

  it('leaves out see-through fences and weighs by provenance', () => {
    const fenced: HomeModel = {
      ...home,
      fences: [
        {
          id: 'f1',
          name: 'Chain',
          kind: 'chain-link',
          path: [
            { x: { value: 0, source: 'measured' }, z: { value: 0, source: 'measured' } },
            { x: { value: 5, source: 'measured' }, z: { value: 0, source: 'measured' } },
          ],
          elevation: { value: 0, source: 'measured' },
          height: { value: 1, source: 'measured' },
        },
        {
          id: 'f2',
          name: 'Privacy',
          kind: 'privacy',
          path: [
            {
              x: { value: 0, source: 'estimated-from-photo' },
              z: { value: 1, source: 'measured' },
            },
            {
              x: { value: 5, source: 'estimated-from-photo' },
              z: { value: 1, source: 'measured' },
            },
          ],
          elevation: { value: 0, source: 'measured' },
          height: { value: 1, source: 'measured' },
        },
      ],
    };
    const base = locateMap(home, undefined).segments.length;
    const segments = locateMap(fenced, undefined).segments;
    expect(segments.length).toBe(base + 1);
    expect(segments.at(-1)!.weight).toBe(0.5);
  });

  it('finds the nearest known point', () => {
    expect(
      nearestKnown(
        [
          { x: 0, z: 0 },
          { x: 3, z: 4 },
        ],
        2.9,
        4,
      )?.distance,
    ).toBeCloseTo(0.1);
    expect(nearestKnown([], 0, 0)).toBeNull();
  });
});

const seg = (ax: number, az: number, bx: number, bz: number): Segment => ({
  ax,
  az,
  bx,
  bz,
  weight: 1,
});

const ROOM: Segment[] = [
  seg(0, 0, 4.2, 0),
  seg(4.2, 0, 4.2, 3.1),
  seg(4.2, 3.1, 2.1, 3.1),
  seg(1.2, 3.1, 0, 3.1),
  seg(0, 3.1, 0, 0),
  seg(2.6, 0, 2.6, 1.2),
];

function along(segments: readonly Segment[], step = 0.05): PlanPoint[] {
  const points: PlanPoint[] = [];
  for (const s of segments) {
    const length = Math.hypot(s.bx - s.ax, s.bz - s.az);
    for (let d = 0; d <= length; d += step)
      points.push({
        x: s.ax + ((s.bx - s.ax) * d) / length,
        z: s.az + ((s.bz - s.az) * d) / length,
      });
  }
  return points;
}

function displaced(points: readonly PlanPoint[], dx: number, dz: number, dyaw: number) {
  return points.map((p) => {
    const [x, z] = rotate([p.x - 2, p.z - 1.5], dyaw);
    return { x: x + 2 + dx, z: z + 1.5 + dz };
  });
}

const worst = (a: readonly PlanPoint[], b: readonly PlanPoint[]) =>
  Math.max(...a.map((p, i) => Math.hypot(p.x - b[i]!.x, p.z - b[i]!.z)));

describe('matching the walls', () => {
  const field = distanceField(ROOM);
  const truth = along(ROOM).filter((_, index) => index % 2 === 0);

  it('finds the room from a start 0.4 m and 9° off', () => {
    const seen = displaced(truth, 0.4, -0.25, 9 * DEG);
    expect(shareOf(field, ROOM, seen)).toBeLessThan(0.3);
    const candidates = runToEnd(search(field, ROOM, seen, FIX_WINDOW));
    const fix = refine(field, ROOM, seen, candidates[0]!);
    const fixed = corrects(fix, seen);
    expect(shareOf(field, ROOM, fixed)).toBeGreaterThan(0.95);
    expect(worst(fixed, truth)).toBeLessThan(0.02);
    expect(margin(candidates)).toBeGreaterThan(0.1);
  });

  it('corrects a small drift inside the check window', () => {
    const seen = displaced(truth, -0.12, 0.08, -2 * DEG);
    const candidates = runToEnd(search(field, ROOM, seen, CHECK_WINDOW));
    const fix = refine(field, ROOM, seen, candidates[0]!);
    expect(worst(corrects(fix, seen), truth)).toBeLessThan(0.02);
  });

  it('does not match points that are not walls', () => {
    const noise = Array.from({ length: 300 }, (_, i) => ({
      x: 0.6 + ((i * 37) % 300) / 100,
      z: 0.5 + ((i * 53) % 200) / 100,
    }));
    const candidates = runToEnd(search(field, ROOM, noise, CHECK_WINDOW));
    expect(candidates[0]?.share ?? 0).toBeLessThan(0.5);
  });

  it('spreads the search over steps, one per row of each turn', () => {
    const steps = search(field, ROOM, truth.slice(0, 50), CHECK_WINDOW);
    let yields = 0;
    while (!steps.next().done) yields++;
    expect(yields).toBe(11 * 13);
  });

  it('steps a search only within its time budget, then finishes it on later frames', () => {
    let now = 0;
    const clock = () => (now += 1);
    const steps = search(field, ROOM, truth, FIX_WINDOW);
    let frames = 0;
    let result = stepWithin(steps, 12, clock);
    while (!result.done) {
      frames++;
      result = stepWithin(steps, 12, clock);
    }
    expect(frames).toBeGreaterThan((41 * 41) / 12 - 2);
    expect(result.value[0]!.share).toBeGreaterThan(0.9);
    expect(result.value.every((c) => c.share >= KEEP_SHARE)).toBe(true);
  });
});

describe('the tolerant match', () => {
  it('gives full credit to 15 cm, part to 30 cm, none beyond; strict is all or nothing at 5 cm', () => {
    [1, 1, 1, 0.5, 0, 0].forEach((expected, index) =>
      expect(credit(TOLERANT, [0, 0.1, 0.15, 0.225, 0.3, 0.5][index]!)).toBeCloseTo(expected),
    );
    expect(credit(TOLERANT, 0.2)).toBeCloseTo(2 / 3);
    expect([0.04, 0.05, 0.2].map((d) => credit(STRICT, d))).toEqual([1, 0, 0]);
  });

  it('keeps the best poses that are far enough apart', () => {
    const c = (dx: number, share: number) => ({ dx, dz: 0, dyaw: 0, pivotX: 0, pivotZ: 0, share });
    expect(
      distinctBest([c(0, 0.9), c(0.1, 0.8), c(1, 0.7), c(2, 0.6)], 2).map((k) => k.dx),
    ).toEqual([0, 1]);
  });

  it('scores only wall faces of 1 m or more', () => {
    const map = locateMap(mockHome, 'souterrain');
    expect(map.scored.length).toBeLessThanOrEqual(map.segments.length);
    for (const s of map.scored)
      expect(Math.hypot(s.bx - s.ax, s.bz - s.az)).toBeGreaterThanOrEqual(1);
  });

  it('finds a cluttered room whose model walls are off by about 10 cm, from 1.5 m and 20° away', () => {
    const model: Segment[] = [
      seg(0, 0, 5.2, 0),
      seg(5.2, 0, 5.2, 3.6),
      seg(5.2, 3.6, 2.4, 3.6),
      seg(1.4, 3.6, 0, 3.6),
      seg(0, 3.6, 0, 0),
      seg(3.1, 0, 3.1, 1.6),
    ];
    const real: Segment[] = [
      seg(0, -0.1, 5.2, -0.1),
      seg(5.28, 0, 5.28, 3.6),
      seg(5.2, 3.68, 2.4, 3.68),
      seg(1.4, 3.6, 0, 3.6),
      seg(0.06, 3.6, 0.06, 0),
      seg(3.1, 0, 3.1, 1.6),
    ];
    const walls = along(real, 0.04);
    const clutter = Array.from({ length: Math.round(walls.length * 0.4) }, (_, i) => ({
      x: 0.7 + ((i * 37) % 380) / 100,
      z: 0.6 + ((i * 53) % 240) / 100,
    }));
    const truth = [...walls, ...clutter];
    const seen = sample(displaced(truth, 1.2, -0.9, 20 * DEG), 300);
    const shown = sample(truth, 300);
    const field = distanceField(model);
    const strictTruth = shareOf(field, model, truth, STRICT);
    expect(strictTruth).toBeLessThan(0.5);
    const candidates = runToEnd(coarseToFine(field, model, seen, WIDE_WINDOW, TOLERANT));
    const fix = refine(field, model, seen, candidates[0]!, 8, TOLERANT.zero);
    const fixed = corrects(fix, seen);
    expect(shareOf(field, model, fixed, TOLERANT)).toBeGreaterThan(0.35);
    const onWalls = fixed.flatMap((p, i) => {
      const truePoint = shown[i]!;
      return walls.includes(truePoint) ? [Math.hypot(p.x - truePoint.x, p.z - truePoint.z)] : [];
    });
    expect(onWalls.length).toBeGreaterThan(150);
    const error = Math.max(...onWalls);
    expect(error).toBeLessThan(0.15);
    expect(margin(candidates, TOLERANT_DISTINCT_M, TOLERANT_DISTINCT_RAD)).toBeGreaterThan(0.08);
  }, 30_000);
});
