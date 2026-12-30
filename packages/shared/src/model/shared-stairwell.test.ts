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
} as const;

const overhead = (x: number, z: number, open: boolean) =>
  open ? height + (headroomAt(home, to.id, x, z) ?? 0) : height - to.slabThickness.value;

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
