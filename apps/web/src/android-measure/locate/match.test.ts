import { angleDiff, rotate } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { mockHome } from '../../test/fixtures';
import { distanceField } from './field';
import type { Correction } from './frame';
import { locateMap, type Segment } from './map';
import {
  centroidOf,
  coarseToFine,
  corrects,
  DISTINCT_M,
  DISTINCT_RAD,
  distinctBest,
  FIX_WINDOW,
  MOST_POINTS,
  refine,
  runToEnd,
  sample,
  shareOf,
  STRICT,
  TOLERANT,
  type Candidate,
  type PlanPoint,
} from './match';
import { DEFAULT_PARAMS } from './params';
import { planeTracks, type PlaneEvent } from './plane-spans';

function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function only<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('nothing there');
  return value;
}

const between = (random: () => number, low: number, high: number) => low + (high - low) * random();

function along(segments: readonly Segment[], step = 0.04): PlanPoint[] {
  return segments.flatMap((s) => {
    const length = Math.hypot(s.bx - s.ax, s.bz - s.az);
    const count = Math.floor(length / step);
    return Array.from({ length: count + 1 }, (_, i) => ({
      x: s.ax + ((s.bx - s.ax) * i * step) / length,
      z: s.az + ((s.bz - s.az) * i * step) / length,
    }));
  });
}

interface Motion {
  yaw: number;
  x: number;
  z: number;
}

const moved = (m: Motion, points: readonly PlanPoint[]) =>
  points.map((p) => {
    const [x, z] = rotate([p.x, p.z], m.yaw);
    return { x: x + m.x, z: z + m.z };
  });

function seenUnder(truth: readonly PlanPoint[], dyaw: number, dx: number, dz: number) {
  const c = centroidOf(truth);
  return truth.map((p) => {
    const [x, z] = rotate([p.x - c.x, p.z - c.z], -dyaw);
    return { x: x + c.x - dx, z: z + c.z - dz };
  });
}

const DEG = Math.PI / 180;
const SEARCHED = 160;
const level = locateMap(mockHome, 'souterrain');
const scored = level.scored;
const field = distanceField(scored);
const box = (() => {
  const all = along(scored);
  const c = centroidOf(all);
  return { minX: c.x - 2.5, maxX: c.x + 1.5, minZ: c.z - 2, maxZ: c.z + 2.5 };
})();
const part = sample(
  along(scored).filter(
    (p) => p.x >= box.minX && p.x <= box.maxX && p.z >= box.minZ && p.z <= box.maxZ,
  ),
  SEARCHED,
);

const seg = (ax: number, az: number, bx: number, bz: number): Segment => ({
  ax,
  az,
  bx,
  bz,
  weight: 1,
});
const ROOM: Segment[] = [
  seg(0, 0, 5.4, 0),
  seg(5.4, 0, 5.4, 2.2),
  seg(5.4, 2.2, 3.3, 2.2),
  seg(3.3, 2.2, 3.3, 3.9),
  seg(3.3, 3.9, 0, 3.9),
  seg(0, 3.9, 0, 0),
  seg(1.7, 0, 1.7, 1.1),
];
const roomField = distanceField(ROOM);
const roomPoints = sample(along(ROOM), SEARCHED);

const corrections = (seed: number, count: number) => {
  const random = seeded(seed);
  const turn = FIX_WINDOW.turn - FIX_WINDOW.turnStep;
  const reach = FIX_WINDOW.reach - FIX_WINDOW.step;
  return Array.from({ length: count }, () => ({
    dyaw: between(random, -turn, turn),
    dx: between(random, -reach, reach),
    dz: between(random, -reach, reach),
  }));
};

describe('the plan matcher recovers a known correction', () => {
  it('samples an asymmetric part of the mock home', () => {
    expect(part.length).toBeGreaterThan(100);
    const c = centroidOf(part);
    const turned = moved({ yaw: Math.PI, x: 2 * c.x, z: 2 * c.z }, part);
    expect(shareOf(field, scored, turned)).toBeLessThan(0.6);
  });

  it.each(corrections(570, 3))(
    'finds dyaw $dyaw, dx $dx, dz $dz in the walls of the mock home within one step and one turn step',
    ({ dyaw, dx, dz }) => {
      const seen = seenUnder(part, dyaw, dx, dz);
      const best = only(runToEnd(coarseToFine(field, scored, seen, FIX_WINDOW, STRICT))[0]);
      expect(Math.abs(best.dx - dx)).toBeLessThanOrEqual(FIX_WINDOW.step);
      expect(Math.abs(best.dz - dz)).toBeLessThanOrEqual(FIX_WINDOW.step);
      expect(Math.abs(angleDiff(best.dyaw, dyaw))).toBeLessThanOrEqual(FIX_WINDOW.turnStep);
    },
    30_000,
  );

  it.each(corrections(642, 2))(
    'finds dyaw $dyaw, dx $dx, dz $dz in an L-shaped room with the default parameters and refine',
    ({ dyaw, dx, dz }) => {
      const seen = seenUnder(roomPoints, dyaw, dx, dz);
      const [best] = runToEnd(
        coarseToFine(
          roomField,
          ROOM,
          seen,
          DEFAULT_PARAMS.fixWindow,
          DEFAULT_PARAMS.scoring,
          DEFAULT_PARAMS.fineWindow,
          DEFAULT_PARAMS.fineAround,
        ),
      );
      const fix = refine(roomField, ROOM, seen, only(best), 8, TOLERANT.zero);
      expect(Math.abs(fix.dx - dx)).toBeLessThanOrEqual(FIX_WINDOW.step);
      expect(Math.abs(fix.dz - dz)).toBeLessThanOrEqual(FIX_WINDOW.step);
      expect(Math.abs(angleDiff(fix.dyaw, dyaw))).toBeLessThanOrEqual(FIX_WINDOW.turnStep);
    },
    30_000,
  );
});

describe('the share of a correction', () => {
  const random = seeded(7);
  const motions = Array.from({ length: 6 }, () => ({
    yaw: between(random, -Math.PI, Math.PI),
    x: between(random, -20, 20),
    z: between(random, -20, 20),
  }));

  it.each(motions)(
    'does not change when the points and the correction move by yaw $yaw, x $x, z $z',
    (motion) => {
      const seen = seenUnder(roomPoints, 6 * DEG, 0.3, -0.2);
      const c: Correction = { dyaw: 6 * DEG, dx: 0.3, dz: -0.2, ...pivotOf(seen) };
      const pivot = only(moved(motion, [{ x: c.pivotX, z: c.pivotZ }])[0]);
      const followed: Correction = {
        dyaw: c.dyaw - motion.yaw,
        dx: c.dx + c.pivotX - pivot.x,
        dz: c.dz + c.pivotZ - pivot.z,
        pivotX: pivot.x,
        pivotZ: pivot.z,
      };
      const before = corrects(c, seen);
      const after = corrects(followed, moved(motion, seen));
      after.forEach((p, i) => {
        const was = only(before[i]);
        expect(p.x).toBeCloseTo(was.x, 9);
        expect(p.z).toBeCloseTo(was.z, 9);
      });
      for (const scoring of [STRICT, TOLERANT])
        expect(shareOf(roomField, ROOM, after, scoring)).toBeCloseTo(
          shareOf(roomField, ROOM, before, scoring),
          9,
        );
      expect(shareOf(roomField, ROOM, before)).toBeGreaterThan(0.95);
    },
  );
});

function pivotOf(points: readonly PlanPoint[]) {
  const c = centroidOf(points);
  return { pivotX: c.x, pivotZ: c.z };
}

describe('sampling the points', () => {
  const lengths = [0, 1, MOST_POINTS - 1, MOST_POINTS, MOST_POINTS + 1, 1_234, 9_999];

  it.each(lengths)('keeps a deterministic subset of %i points, at most MOST_POINTS', (length) => {
    const points = Array.from({ length }, (_, i) => ({ x: i, z: -i }));
    const once = sample(points);
    const again = sample(points);
    expect(again).toEqual(once);
    expect(once.length).toBe(Math.min(length, MOST_POINTS));
    const from = new Set(points);
    expect(once.every((p) => from.has(p))).toBe(true);
    expect(new Set(once).size).toBe(once.length);
  });

  it.each([1, 17, 250])('keeps at most %i points when asked for that many', (most) => {
    const points = Array.from({ length: 1_000 }, (_, i) => ({ x: i, z: 0 }));
    expect(sample(points, most)).toHaveLength(most);
  });
});

describe('the distinct best candidates', () => {
  const random = seeded(11);
  const candidates: Candidate[] = Array.from({ length: 600 }, () => ({
    dx: between(random, -1, 1),
    dz: between(random, -1, 1),
    dyaw: between(random, -20 * DEG, 20 * DEG),
    pivotX: 0,
    pivotZ: 0,
    share: random(),
  })).sort((a, b) => b.share - a.share);
  const apart = (a: Candidate, b: Candidate) =>
    Math.hypot(a.dx - b.dx, a.dz - b.dz) > DISTINCT_M || Math.abs(a.dyaw - b.dyaw) > DISTINCT_RAD;

  it.each([1, 5, 40, 600])('keeps up to %i candidates, each pair apart', (most) => {
    const kept = distinctBest(candidates, most);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThanOrEqual(most);
    kept.forEach((a, i) => kept.slice(i + 1).forEach((b) => expect(apart(a, b)).toBe(true)));
    expect(kept[0]).toBe(candidates[0]);
  });

  it('drops only a candidate close to a better one it kept', () => {
    const kept = distinctBest(candidates, candidates.length);
    for (const c of candidates)
      if (!kept.includes(c))
        expect(kept.some((k) => k.share >= c.share && !apart(k, c))).toBe(true);
  });
});

describe('the plane tracks', () => {
  const plane = (id: number, t: number, x: number): PlaneEvent => ({
    kind: 'plane',
    id,
    t,
    origin: [x, 1, 0],
    normal: [1, 0, 0],
    polygon: [
      [x, 0, 0],
      [x, 2, 1],
    ],
  });
  const gone = (id: number, t: number): PlaneEvent => ({ kind: 'plane-gone', id, t });
  const events: PlaneEvent[] = [
    plane(1, 100, 0),
    plane(2, 100, 1),
    plane(3, 100, 2),
    plane(1, 200, 0.1),
    gone(2, 200),
    plane(3, 200, 2.1),
    plane(4, 300, 3),
    gone(1, 300),
    gone(3, 300),
  ];
  const byId = (events: readonly PlaneEvent[]) =>
    [...planeTracks(events)].sort((a, b) => a.id - b.id);

  function shuffledWithinTimes(seed: number) {
    const random = seeded(seed);
    const times = [...new Set(events.map(({ t }) => t))];
    return times.flatMap((t) =>
      events
        .filter((event) => event.t === t)
        .map((event) => ({ event, key: random() }))
        .sort((a, b) => a.key - b.key)
        .map(({ event }) => event),
    );
  }

  it.each([1, 2, 3, 4, 5])(
    'are the same when events of different planes at one time are reordered (seed %i)',
    (seed) => {
      expect(byId(shuffledWithinTimes(seed))).toEqual(byId(events));
    },
  );

  it('are the same when one plane is updated and gone at one time, in either order', () => {
    const first = [plane(5, 100, 0), plane(5, 200, 0.2), gone(5, 200)];
    const second = [plane(5, 100, 0), gone(5, 200), plane(5, 200, 0.2)];
    expect(byId(second)).toEqual(byId(first));
  });

  it('keep the arrival order of two updates of one plane at one time', () => {
    const [track] = planeTracks([plane(6, 100, 0), plane(6, 100, 0.5)]);
    expect(track?.updates.map(({ origin }) => origin[0])).toEqual([0, 0.5]);
  });
});
