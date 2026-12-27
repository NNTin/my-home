import { HomeModel } from '@my-home/shared';
import { viewerHome, viewerModel } from '@my-home/shared/viewer';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import { buildHome } from '../builder/buildHome';
import { apartmentFocus } from './focus';

const LEVEL = 'souterrain';
const whole = HomeModel.parse(structuredClone(realHomeJson));
const reduced = viewerModel(viewerHome(whole));
const fromWhole = buildHome(whole);
const fromReduced = buildHome(reduced);

const onLevel = (list: readonly { levelId: string }[]) =>
  list.filter((item) => item.levelId === LEVEL);

describe("the builder on the viewer's reduced home model", () => {
  it('builds the stair of the stair hall as from the whole model', () => {
    expect(fromReduced.stairs).toHaveLength(1);
    expect(fromReduced.stairs).toEqual(onLevel(fromWhole.stairs));
  });

  it('builds the level modelled inside as from the whole model', () => {
    for (const key of [
      'walls',
      'wallFaces',
      'skirting',
      'doorReveals',
      'openings',
      'ceilings',
      'roomFloors',
      'roomCeilings',
    ] as const) {
      expect(onLevel(fromWhole[key]).length, key).toBeGreaterThan(0);
      expect(onLevel(fromReduced[key]), key).toEqual(onLevel(fromWhole[key]));
    }
    expect(fromReduced.slabs.find((s) => s.levelId === LEVEL)).toEqual(
      fromWhole.slabs.find((s) => s.levelId === LEVEL),
    );
  });

  it('builds no site, no roof and nothing of another level but the floor the stair reaches', () => {
    expect(fromReduced.terrain).toEqual([]);
    expect(fromReduced.outdoorAreas).toEqual([]);
    expect(fromReduced.outbuildings).toEqual([]);
    expect(fromReduced.fences).toEqual([]);
    expect(fromReduced.roofPlanes).toEqual([]);
    expect(fromReduced.roofWindows).toEqual([]);
    expect(fromReduced.chimneys).toEqual([]);
    expect(fromReduced.levels.map((l) => l.id)).toEqual([LEVEL, 'ground-floor']);
    for (const key of ['walls', 'openings', 'roomFloors', 'ceilings'] as const) {
      expect(
        fromReduced[key].filter((item) => item.levelId !== LEVEL),
        key,
      ).toEqual([]);
    }
  });

  it('cuts the Apartment focus as from the whole model', () => {
    const focusOfWhole = apartmentFocus(whole, undefined, fromWhole, LEVEL).scene;
    const focusOfReduced = apartmentFocus(reduced, undefined, fromReduced, LEVEL).scene;
    for (const key of ['walls', 'wallFaces', 'openings', 'doorReveals'] as const) {
      expect(onLevel(focusOfReduced[key]), key).toEqual(onLevel(focusOfWhole[key]));
    }
  });
});
