import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { headroomAt } from './headroom';
import { HomeModel } from './home-model';
import { stairLayout } from './stair-layout';

const home = HomeModel.parse(
  JSON.parse(readFileSync(new URL('../../../../data/homes/home.json', import.meta.url), 'utf8')),
);
const STAIR = 'stair-ground-floor-stairwell-first-floor';
const stair = home.stairs?.find((s) => s.id === STAIR);
const level = (id: string) => home.levels.find((l) => l.id === id);
const from = level('ground-floor');
const to = level('first-floor');
if (!stair || !from || !to) throw new Error('the shared stair or its levels are missing');
const height = to.elevation.value - from.elevation.value;
const layout = stairLayout(stair, height);
const DIN = {
  rise: [0.14, 0.19],
  going: [0.26, 0.37],
  stride: [0.59, 0.65],
  headroom: 2.0,
  guard: 1.0,
} as const;

const overhead = (x: number, z: number, open: boolean) =>
  open ? height + (headroomAt(home, to.id, x, z) ?? 0) : height - to.slabThickness.value;

type P = readonly [number, number];
const WELL_GAP = 0.3;
const FOOT = 0.15;
const FALL = 1.0;
const add = ([x, z]: P, [dx, dz]: P, t: number): P => [x + dx * t, z + dz * t];
const inConvex = (p: P, poly: readonly P[]) => {
  const sides = poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length] ?? a;
    return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  });
  return sides.every((c) => c > 1e-6) || sides.every((c) => c < -1e-6);
};
const openSteps = layout.steps.filter(
  (s) => s.top > height - to.slabThickness.value - DIN.headroom + 1e-6,
);
const ring = (c: readonly P[]): P[] => [0, 1, 3, 2].flatMap((i) => (c[i] ? [c[i]] : []));
const inOpening = (p: P) => openSteps.some((s) => inConvex(p, ring(s.corners)));
const atticWalls = home.walls.filter((w) => w.levelId === to.id);
const footprint = (w: (typeof atticWalls)[number]): P[] => {
  const [sx, sz, ex, ez] = [w.start.x.value, w.start.z.value, w.end.x.value, w.end.z.value];
  const len = Math.hypot(ex - sx, ez - sz);
  const [nx, nz] = [
    (-(ez - sz) / len) * (w.thickness.value / 2),
    ((ex - sx) / len) * (w.thickness.value / 2),
  ];
  return [
    [sx + nx, sz + nz],
    [ex + nx, ez + nz],
    [ex - nx, ez - nz],
    [sx - nx, sz - nz],
  ];
};
const guards = atticWalls.filter((w) => w.height.value >= DIN.guard).map(footprint);

function freeEdges() {
  const free: { p: P; out: P; drop: number }[] = [];
  for (const step of openSteps) {
    const c = ring(step.corners);
    const mid: P = [
      c.reduce((a, [x]) => a + x, 0) / c.length,
      c.reduce((a, [, z]) => a + z, 0) / c.length,
    ];
    c.forEach((a, i) => {
      const b = c[(i + 1) % c.length] ?? a;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const dir: P = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      const half = add(a, dir, len / 2);
      const n0: P = [-dir[1], dir[0]];
      const out: P =
        (half[0] - mid[0]) * n0[0] + (half[1] - mid[1]) * n0[1] > 0 ? n0 : [-n0[0], -n0[1]];
      const samples = Array.from({ length: Math.floor(len / 0.02) - 1 }, (_, k) =>
        add(a, dir, 0.02 * (k + 1)),
      );
      const joined = samples.map((p) =>
        Array.from({ length: WELL_GAP / 0.01 }, (_, k) => add(p, out, 0.01 * (k + 1))).some(
          inOpening,
        ),
      );
      samples.forEach((p, k) => {
        const reach = Math.round(WELL_GAP / 0.02);
        const before = joined.slice(Math.max(0, k - reach), k).includes(true);
        const after = joined.slice(k + 1, k + 1 + reach).includes(true);
        if (!joined[k] && !(before && after)) free.push({ p, out, drop: height - step.top });
      });
    });
  }
  return free;
}

describe('the shared stair from the ground floor to the attic', () => {
  it('is the house’s, in no apartment, a dog-leg of seven and eight risers', () => {
    expect(stair.apartmentId).toBeUndefined();
    const flights = layout.walked.map((f) => f.treads + 1);
    expect(flights).toEqual([7, 8]);
    expect(layout.steps.filter((s) => s.part === 'landing')).toHaveLength(1);
  });

  it('keeps DIN 18065 for a house with more than two flats: rise, going, stride and width', () => {
    const going = layout.walked.map((f) => f.going);
    expect(layout.rise).toBeGreaterThanOrEqual(DIN.rise[0]);
    expect(layout.rise).toBeLessThanOrEqual(DIN.rise[1]);
    for (const g of going) {
      expect(g).toBeGreaterThanOrEqual(DIN.going[0] - 1e-9);
      expect(g).toBeLessThanOrEqual(DIN.going[1]);
      expect(2 * layout.rise + g).toBeGreaterThanOrEqual(DIN.stride[0]);
      expect(2 * layout.rise + g).toBeLessThanOrEqual(DIN.stride[1]);
    }
    expect(stair.width.value).toBeGreaterThanOrEqual(1.0);
  });

  it('leaves 2.00 m above every nosing and landing corner, under the attic floor and the real roof', () => {
    const short: string[] = [];
    layout.steps.forEach((step, i) => {
      const open = step.top > height - to.slabThickness.value - DIN.headroom + 1e-6;
      const nosings = step.part === 'tread' ? step.corners.slice(0, 2) : step.corners;
      for (const [x, z] of nosings) {
        const clear = overhead(x, z, open) - step.top;
        if (clear < DIN.headroom - 0.005) short.push(`${step.part} ${i}: ${clear.toFixed(3)}`);
      }
    });
    expect(short).toEqual([]);
  });

  it("opens the attic floor from the lower flight's third step, as the builder does", () => {
    const open = layout.steps.findIndex(
      (s) => s.top > height - to.slabThickness.value - DIN.headroom + 1e-6,
    );
    expect(open).toBe(2);
  });

  it('guards every free edge of the attic opening over a fall of more than 1 m with a wall on the floor', () => {
    const unguarded = freeEdges()
      .filter((e) => e.drop > FALL)
      .filter(
        (e) =>
          !Array.from({ length: FOOT / 0.005 }, (_, k) => add(e.p, e.out, 0.005 * (k + 1))).some(
            (q) => guards.some((g) => inConvex(q, g)),
          ),
      )
      .map((e) => e.p.map((v) => v.toFixed(2)).join(','));
    expect([...new Set(unguarded)]).toEqual([]);
  });

  it("stands the well's balustrade on the attic floor, never over the opening", () => {
    const wall = atticWalls.find((w) => w.id === 'first-floor-wall-stairwell-well');
    if (!wall) throw new Error('the balustrade is missing');
    const [a, b, c, d] = footprint(wall);
    if (!a || !b || !c || !d) throw new Error('the balustrade has no footprint');
    const over = Array.from({ length: 21 }, (_, i) =>
      Array.from({ length: 5 }, (_, j) => {
        const top = add(a, [(b[0] - a[0]) / 20, (b[1] - a[1]) / 20], i);
        return add(top, [(d[0] - a[0]) / 4, (d[1] - a[1]) / 4], j);
      }),
    )
      .flat()
      .filter(inOpening);
    expect(over).toEqual([]);
  });

  it('arrives in the attic under 2.00 m of roof or more, across the arrival landing', () => {
    const top = stair.path.at(-1);
    if (!top) throw new Error('the stair has no top');
    for (const dz of [0, 0.5, 1.0])
      for (const dx of [-0.5, 0, 0.5])
        expect(headroomAt(home, to.id, top.x.value + dx, top.z.value + dz)).toBeGreaterThanOrEqual(
          DIN.headroom,
        );
  });
});
