import type { Appearance, AppearanceRequest } from '@my-home/shared/masks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createScope } from '../../../scope/scope';
import type { CatVectors } from './identity';
import { alikeTo, claimOf } from './identity';
import { PetLooks } from './looks';
import { ObjectTracking } from './tracking';
import type { Found } from './types';

vi.mock('./identity', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./identity')>();
  return { ...actual, alikeTo: vi.fn(actual.alikeTo), claimOf: vi.fn(actual.claimOf) };
});

const FLOOR = { y: 0, levelId: 'souterrain' };
const DOWN = (25 * Math.PI) / 180;
const [cos, sin] = [Math.cos(DOWN), Math.sin(DOWN)];
const FRAME = {
  projection: [1.9, 0, 0, 0, 0, 0.88, 0, 0, 0, 0, -1.002, -1, 0, 0, -0.1, 0],
  transform: [1, 0, 0, 0, 0, cos, -sin, 0, 0, sin, cos, 0, 0, 1.4, 0, 1],
  floorY: 0,
  plan: { yaw: 0, tx: 10, tz: 20, ty: 0 },
  depth: null,
};
const VECTOR = { model: 'dinov2-small-int8', values: [1, 0] };
const CATS: CatVectors[] = [{ actorId: 'chili', vectors: [VECTOR] }];
const LOOK = { ...VECTOR, coverage: 1, confidence: 1 };

const person = (left: number): Found => ({
  name: 'person',
  score: 0.9,
  box: [left, 0.1, 0.2, 0.8],
});
const cat = (left: number): Found => ({ name: 'cat', score: 0.8, box: [left, 0.75, 0.15, 0.1] });

function session(people: boolean) {
  let now = 0;
  let id = 0;
  const tracking = new ObjectTracking(people);
  tracking.know(CATS);
  const cuts: number[] = [];
  const asked: AppearanceRequest[] = [];
  const sharing = { homeId: 'home', signal: createScope().signal };
  const looks = new PetLooks({
    now: () => now,
    inference: () => 'on',
    cut: (picture) => cuts.push(picture),
    ask: (_, request) => {
      asked.push(request);
      return Promise.resolve({
        mask: { model: 'edgetam', width: 8, height: 8, png: '', coverage: 1, confidence: 1 },
        vector: VECTOR,
      } satisfies Appearance);
    },
    keep: (track, look) => tracking.keep(track, look),
  });
  const recorded: (Found & { at?: unknown })[] = [];
  const picture = async (found: Found[]) => {
    const answers = tracking.answer(now, found, FRAME);
    found.forEach((one, index) => {
      const at = answers[index]?.at;
      recorded.push(at ? { ...one, at } : one);
    });
    const before = cuts.length;
    looks.see(sharing, {
      id: id++,
      view: 'whole',
      width: 320,
      height: 693,
      found,
      pets: answers.map(({ pet }) => pet),
    });
    if (cuts.length > before) await looks.cutOut({ id: cuts.at(-1) ?? -1, ms: 1, jpeg: '/9j/' });
    now += 200;
  };
  return { tracking, cuts, asked, recorded, picture, now: () => now };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('people in a Locate session', () => {
  it('are not tracked while the people setting is off', async () => {
    const s = session(false);
    for (let n = 0; n < 10; n++) await s.picture([person(0.3)]);
    expect(s.tracking.peopleVisible).toBe(0);
    expect(s.tracking.peopleReadings(s.now(), FLOOR).filter(Boolean)).toEqual([]);
  });

  it('are anonymous markers with a place and no name', async () => {
    const s = session(true);
    for (let n = 0; n < 10; n++) await s.picture([person(0.3 + n * 0.01)]);
    const [marker, ...rest] = s.tracking.peopleReadings(s.now(), FLOOR);
    expect(rest).toEqual([null, null, null]);
    expect(marker?.pose.levelId).toBe('souterrain');
    expect(marker).not.toHaveProperty('actorId');
    expect(s.tracking.report()).toMatchObject({ people: 1, shown: 0, animals: 0 });
    expect(s.tracking.visible).toBe(0);
    expect(s.tracking.readings(s.now(), FLOOR)).toEqual([null, null, null, null]);
  });

  it('never get a crop, a vector, a likeness or a name, nor a place in the recording', async () => {
    const s = session(true);
    for (let n = 0; n < 30; n++) await s.picture([person(0.1), person(0.6)]);
    expect(s.tracking.peopleVisible).toBe(2);
    expect(s.cuts).toEqual([]);
    expect(s.asked).toEqual([]);
    for (let track = 0; track < 10; track++) s.tracking.keep(track, LOOK);
    expect(s.tracking.looks).toEqual([]);
    expect(s.tracking.named).toEqual([]);
    expect(s.tracking.comparison).toEqual({ looks: 0, named: 0, alike: new Map() });
    expect(alikeTo).not.toHaveBeenCalled();
    expect(claimOf).not.toHaveBeenCalled();
    expect(s.recorded.filter((one) => 'at' in one)).toEqual([]);
  });

  it('leave a cat beside them its looks and its name', async () => {
    const s = session(true);
    for (let n = 0; n < 40; n++) await s.picture([person(0.05), cat(0.7)]);
    expect(s.asked.length).toBeGreaterThan(2);
    expect(s.asked.every(({ category }) => category === 'pet')).toBe(true);
    expect(s.tracking.named).toEqual(['chili']);
    expect(s.recorded.filter((one) => 'at' in one).every(({ name }) => name === 'cat')).toBe(true);
  });
});
