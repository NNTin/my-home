import { HomeModel, HomeSeed, type ParamValues } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import seedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import { alongRod, closedAt, slidTo, travelNear, travelsOf } from './curtainDrag';
import { curtainPanels, type CurtainUse } from './curtainParts';

const model = HomeModel.parse(structuredClone(homeJson));
const seed = HomeSeed.parse(structuredClone(seedJson));
const scene = buildHome(
  model,
  new Map<string, ParamValues>(seed.openingOverrides.map((o) => [o.useId, o.params])),
);
const south = scene.openings.find((o) => o.id === 'window-souterrain-living-room-south');
if (!south) throw new Error('the south window is in the home');
const travels = (use: CurtainUse) => travelsOf(curtainPanels(use, 0), curtainPanels(use, 1));

describe('the closed value under a pointer', () => {
  it('is how far along the rod, on screen, from the open edge to the closed one', () => {
    expect(closedAt([150, 0], [100, 0], [300, 0])).toBeCloseTo(0.25);
    expect(closedAt([300, 0], [100, 0], [300, 0])).toBe(1);
  });

  it('reads a rod seen at an angle by projecting onto its line', () => {
    expect(closedAt([150, 150], [100, 100], [300, 300])).toBeCloseTo(0.25);
    expect(closedAt([200, 100], [100, 100], [300, 300])).toBeCloseTo(0.25);
    expect(closedAt([100, 200], [100, 100], [300, 300])).toBeCloseTo(0.25);
  });

  it('is clamped between open and closed', () => {
    expect(closedAt([0, 0], [100, 0], [300, 0])).toBe(0);
    expect(closedAt([900, 40], [100, 0], [300, 0])).toBe(1);
  });

  it('works for a panel that closes leftwards, and for a rod seen end on', () => {
    expect(closedAt([250, 0], [300, 0], [100, 0])).toBeCloseTo(0.25);
    expect(closedAt([250, 0], [200, 0], [200, 0])).toBe(0);
  });
});

describe('a slide', () => {
  it('moves the leading edge by as much as the pointer moves along the rod, from where it was grabbed', () => {
    const grabbed = 0.2 - alongRod([150, 0], [100, 0], [300, 0]);
    expect(slidTo(alongRod([150, 0], [100, 0], [300, 0]), grabbed)).toBeCloseTo(0.2);
    expect(slidTo(alongRod([250, 0], [100, 0], [300, 0]), grabbed)).toBeCloseTo(0.7);
    expect(slidTo(alongRod([900, 0], [100, 0], [300, 0]), grabbed)).toBe(1);
    expect(slidTo(alongRod([-900, 0], [100, 0], [300, 0]), grabbed)).toBe(0);
  });
});

describe('the travel of a panel', () => {
  it('runs from its open leading edge to its closed one, at the rod', () => {
    const [one, ...more] = travels(south);
    expect(more).toEqual([]);
    if (!one) throw new Error('one panel');
    expect(Math.abs(one.closed[0] - one.open[0])).toBeGreaterThan(0.5);
    expect(Math.abs(one.end - one.open[0])).toBeLessThan(Math.abs(one.end - one.closed[0]));
    expect(one.open[1]).toBeCloseTo(one.closed[1]);
  });

  it('is one per side for a pair, each closing towards the middle', () => {
    const pair = travels({ ...south, values: { ...south.values, curtain: 'both' } });
    expect(pair).toHaveLength(2);
    const [a, b] = pair;
    if (!a || !b) throw new Error('two panels');
    expect(Math.sign(a.closed[0] - a.open[0])).toBe(-Math.sign(b.closed[0] - b.open[0]));
    expect(travelNear(a.end, pair, 0)).toBe(0);
    expect(travelNear(b.end, pair, 0)).toBe(1);
  });

  it('picks the panel under the press, between its end and its leading edge', () => {
    const pair = travels({ ...south, values: { ...south.values, curtain: 'both' } });
    const [a] = pair;
    if (!a) throw new Error('a panel');
    const halfway = a.open[0] + (a.closed[0] - a.open[0]) / 2;
    expect(travelNear(halfway, pair, 1)).toBe(0);
  });
});
