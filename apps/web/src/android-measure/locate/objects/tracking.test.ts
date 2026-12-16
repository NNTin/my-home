import { describe, expect, it } from 'vitest';
import type { DepthSampler } from '../points';
import type { PictureFrame } from './position';
import { checkedPlan, ObjectTracking, trackKindOf } from './tracking';
import type { Found } from './types';

const PROJECTION = [1.9, 0, 0, 0, 0, 0.88, 0, 0, 0, 0, -1.002, -1, 0, 0, -0.1, 0];
const DOWN = (25 * Math.PI) / 180;
const TRANSFORM = [
  1,
  0,
  0,
  0,
  0,
  Math.cos(DOWN),
  -Math.sin(DOWN),
  0,
  0,
  Math.sin(DOWN),
  Math.cos(DOWN),
  0,
  0,
  1.4,
  0,
  1,
];
const FLOOR = { y: -2.6, levelId: 'souterrain' };

const picture = (depth: DepthSampler | null = null): PictureFrame => ({
  projection: PROJECTION,
  transform: TRANSFORM,
  floorY: 0,
  plan: { yaw: 0, tx: 10, tz: 20, ty: 0 },
  depth,
});

const cat = (left: number, score = 0.7): Found => ({
  name: 'cat',
  score,
  box: [left, 0.4, 0.2, 0.2],
});

function watch(tracking: ObjectTracking, from: number, pictures: number, found: () => Found[]) {
  let t = from;
  for (let n = 0; n < pictures; n++) {
    tracking.answer(t, found(), picture());
    t += 200;
  }
  return t;
}

describe('animals tracked in a Locate session', () => {
  it('tracks cats and dogs, and nothing else the detector knows', () => {
    const names = ['cat', 'Dog', 'person', 'couch', 'bird'];
    expect(names.map((name) => trackKindOf(name))).toEqual(['pet', 'pet', null, null, null]);
    expect(names.map((name) => trackKindOf(name, true))).toEqual([
      'pet',
      'pet',
      'person',
      null,
      null,
    ]);
  });

  it('gives a seen cat a marker on the level’s floor, in home coordinates', () => {
    const tracking = new ObjectTracking();
    const t = watch(tracking, 0, 3, () => [cat(0.4)]);
    const [first, ...rest] = tracking.readings(t, FLOOR);
    expect(rest).toEqual([null, null, null]);
    expect(first?.pose.levelId).toBe('souterrain');
    expect(first?.pose.position.y).toBe(-2.6);
    expect(first?.pose.position.x).toBeCloseTo(10, 0);
    expect(first?.pose.position.z).toBeLessThan(19);
    expect(tracking.report()).toMatchObject({ pictures: 3, animals: 3, byFloor: 3, shown: 1 });
  });

  it('shows nothing for a person, a sofa or a single false alarm', () => {
    const tracking = new ObjectTracking();
    const others: Found[] = [
      { name: 'person', score: 0.9, box: [0.1, 0.1, 0.3, 0.5] },
      { name: 'couch', score: 0.8, box: [0.5, 0.4, 0.4, 0.3] },
    ];
    tracking.answer(0, [...others, cat(0.4)], picture());
    const t = watch(tracking, 200, 12, () => others);
    expect(tracking.readings(t, FLOOR)).toEqual([null, null, null, null]);
    expect(tracking.report()).toMatchObject({ animals: 1, shown: 0, mostAtOnce: 0 });
  });

  it('places nothing while Locate has no checked position, and counts it', () => {
    const tracking = new ObjectTracking();
    for (let n = 0; n < 5; n++) tracking.answer(n * 200, [cat(0.4)], null);
    expect(tracking.readings(1000, FLOOR)).toEqual([null, null, null, null]);
    expect(tracking.report()).toMatchObject({ animals: 5, noPosition: 5, shown: 0 });
  });

  it('does not take the walk-mode start for a checked position before depth has confirmed it', () => {
    const start = { yaw: 2.5, tx: 4, tz: 11, ty: 0 };
    expect(checkedPlan(start, false)).toBeNull();
    expect(checkedPlan(start, true)).toBe(start);
    expect(checkedPlan(null, true)).toBeNull();
    const tracking = new ObjectTracking();
    const seen = (n: number, checked: boolean) => {
      const plan = checkedPlan(start, checked);
      tracking.answer(n * 200, [cat(0.4)], plan && { ...picture(), plan });
    };
    for (let n = 0; n < 5; n++) seen(n, false);
    expect(tracking.readings(1000, FLOOR)).toEqual([null, null, null, null]);
    expect(tracking.report()).toMatchObject({ animals: 5, noPosition: 5, shown: 0 });
    for (let n = 5; n < 8; n++) seen(n, true);
    expect(tracking.readings(1600, FLOOR)[0]).not.toBeNull();
    expect(tracking.report()).toMatchObject({ noPosition: 5, byFloor: 3, shown: 1 });
  });

  it('hides a cat that is no longer seen and brings it back under the same marker', () => {
    const tracking = new ObjectTracking();
    const t = watch(tracking, 0, 4, () => [cat(0.4)]);
    expect(tracking.visible).toBe(1);
    expect(tracking.readings(t - 100, FLOOR)[0]?.quality?.state).toBe('tracking');
    expect(tracking.readings(t + 1_000, FLOOR)[0]?.quality?.state).toBe('limited');
    expect(tracking.readings(t + 3_000, FLOOR)).toEqual([null, null, null, null]);
    expect(tracking.report()).toMatchObject({ shown: 1, lost: 1, returned: 0 });
    tracking.answer(t + 6_000, [cat(0.45)], picture());
    const back = tracking.readings(t + 6_100, FLOOR);
    expect(back[0]).not.toBeNull();
    expect(back.slice(1)).toEqual([null, null, null]);
    expect(tracking.report()).toMatchObject({ shown: 1, lost: 1, returned: 1 });
  });

  it('writes each animal’s place into the answer’s line, and none for other objects', () => {
    const tracking = new ObjectTracking();
    const places = tracking.answer(
      0,
      [{ name: 'couch', score: 0.8, box: [0.5, 0.4, 0.4, 0.3] }, cat(0.4)],
      picture(),
    );
    expect(places[0]).toEqual({ at: null, pet: null });
    expect(places[1]).toMatchObject({ at: { how: 'floor', raised: false }, pet: null });
  });
});
