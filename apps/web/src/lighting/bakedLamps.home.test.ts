import { HomeModel, HomeSeed } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import seedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import { defaultVisibility } from '../builder/visibility';
import { furniture } from '../catalog/furniture';
import { createContext, defaultSettings } from '../editor/operations';
import { furnitureViews } from '../scene/furnitureViews';
import { withBlockers } from './bakeBlockers';
import { BAKE_SLICE_MS, BakedLamps, bakeLamps, packBakes } from './bakedLamps';
import { withApertures } from './bakeOpenings';
import { interiorBoxes } from './interiorAmbient';
import {
  bakeBox,
  bakeBoxSteps,
  nodeCount,
  reaches,
  texelCount,
  type BakeBox,
  type BakeLamp,
} from './lampBake';
import { lampRooms, sceneEmitters } from './lamps';
import { furnished, sunInterior } from './sunInterior';
import { skyPatches } from './windowBake';
import { BAKE_CELL, MAP_TEXEL } from '../graphics/roomBounds';

const UNIT_MICROSECONDS = 1;
const STEP_UNITS = (BAKE_SLICE_MS * 1000) / UNIT_MICROSECONDS / 2;

function ourHome() {
  const model = HomeModel.parse(structuredClone(homeJson));
  const seed = HomeSeed.parse(structuredClone(seedJson));
  const scene = buildHome(model);
  const ctx = createContext(model, furniture, defaultSettings);
  const items = seed.placements.map((p) => ({
    id: p.id,
    typeId: p.typeId,
    name: p.name,
    levelId: p.levelId,
    position: p.position,
    rotationY: p.rotationY,
    ...(p.mounting !== undefined && p.mounting !== 'floor' && { mounting: p.mounting }),
    ...(p.elevation !== undefined && p.elevation !== 0 && { elevation: p.elevation }),
    params: { ...p.params },
  }));
  const views = furnitureViews(ctx, items, scene, defaultVisibility(scene));
  const emitters = sceneEmitters(views, lampRooms(scene));
  const interior = furnished(sunInterior(scene), views);
  const boxes = withBlockers(
    withApertures(interiorBoxes(interior?.rooms ?? []), interior?.apertures),
    interior?.blockers,
  );
  return { emitters, boxes };
}

function planned(box: BakeBox, lamps: readonly BakeLamp[]) {
  const [sx, sy, sz] = box.max.map((high, axis) => high - (box.min[axis] ?? 0));
  const [nx, ny, nz] = [sx, sy, sz].map((size) => nodeCount(size ?? 0, BAKE_CELL));
  const [tx, tz] = [sx, sz].map((size) => texelCount(size ?? 0, MAP_TEXEL));
  const reaching = lamps.filter((lamp) => reaches(lamp, box)).length;
  const sources = reaching + skyPatches(box.windows ?? []).length;
  return {
    yields: (ny ?? 0) * (nz ?? 0) + 2 * (reaching + (tx ?? 0) * (tz ?? 0)),
    largest: (nx ?? 0) * sources,
  };
}

function yields(box: BakeBox, lamps: readonly BakeLamp[]): number {
  const steps = bakeBoxSteps(box, lamps);
  let count = 0;
  while (!steps.next().done) count++;
  return count;
}

function drain(queue: (() => void)[]): void {
  for (let run = queue.shift(); run; run = queue.shift()) run();
}

describe('the lamp bake of "Our home"', () => {
  const { emitters, boxes } = ourHome();

  const lamps = bakeLamps(emitters);

  it('yields after each volume row, each lamp’s shade grid and each map texel of every room', () => {
    expect(boxes.length).toBeGreaterThan(10);
    expect(boxes.map((box) => yields(box, lamps))).toEqual(
      boxes.map((box) => planned(box, lamps).yields),
    );
  });

  it('holds at most half a slice of lamp and sky evaluations in one step of any room', () => {
    const largest = Math.max(...boxes.map((box) => planned(box, lamps).largest));
    expect(largest).toBeGreaterThan(0);
    expect(largest).toBeLessThanOrEqual(STEP_UNITS);
  });

  it('shows what one whole bake of every room shows', () => {
    const queue: (() => void)[] = [];
    const bake = new BakedLamps(() => {}, { schedule: (run) => queue.push(run) });
    bake.update(boxes, emitters);
    drain(queue);
    const shown = bake.update(boxes, emitters);
    expect(shown?.packed).toEqual(packBakes(boxes.map((box) => bakeBox(box, lamps))));
    bake.dispose();
  }, 120_000);
});
