import { catalog, defaultParams } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import type { PieceContext } from '../catalog/types';
import { windowParts } from '../catalog/openings/window';
import { CURTAIN_TRANSMITTANCE } from '../catalog/openings/curtainBacklight';
import { backlightUniforms, showDaylight } from '../finishes/backlightSurface';
import { daylightOnWindow } from '../lighting/backlight';
import { environmentIntensity, rigFor, withSceneTime } from '../lighting/rig';
import { atSceneMinute, homeTime } from '../lighting/sceneTime';
import { STUDIO_IRRADIANCE } from '../lighting/sky';
import { partBatches } from './PartsMesh';

const ID = 'window.tilt-turn';
const OPENING: PieceContext = {
  width: 0.88,
  height: 0.78,
  wallDepth: 0.48,
  sill: 1.25,
  outside: 1,
  headroom: 0,
};
const spring = homeTime(Date.UTC(2026, 2, 20, 11));
const rigAt = (minute: number) =>
  withSceneTime(rigFor({ kind: 'eye' }), atSceneMinute(spring, minute), 0);

const ALBEDO = 0.5;
const diffuse = (irradiance: number) => (irradiance * ALBEDO) / Math.PI;

function centreWeight(): number {
  const type = catalog.get(ID);
  if (!type) throw new Error(ID);
  const parts = windowParts(
    ID,
    { ...defaultParams(type), curtain: 'right', curtainClosed: 1, curtainFabric: 1.4 },
    OPENING,
  ).filter((p) => p.role === 'curtain' && p.shape === 'sheet');
  const lit = partBatches(parts).find((b) => b.material?.backlit);
  const weights = lit?.geometry.getAttribute('backlight');
  const position = lit?.geometry.getAttribute('position');
  if (!weights || !position) throw new Error('a backlit curtain batch');
  let nearest = 0;
  for (let i = 1; i < position.count; i += 1)
    if (
      Math.hypot(position.getX(i), position.getY(i)) <
      Math.hypot(position.getX(nearest), position.getY(nearest))
    )
      nearest = i;
  return weights.getX(nearest);
}

describe('daylight through a curtain', () => {
  it('lights a closed curtain’s texel in front of the window, lit from behind, brighter than the same texel lit from the room alone, by one plus the light it lets through over the room’s', () => {
    const rig = rigAt(12 * 60);
    const weight = centreWeight();
    expect(weight).toBeCloseTo(CURTAIN_TRANSMITTANCE, 6);
    const window = daylightOnWindow(rig);
    expect(window).toBeCloseTo(STUDIO_IRRADIANCE.side * rigFor({ kind: 'eye' }).environment, 6);
    const room = STUDIO_IRRADIANCE.side * environmentIntensity(rig, true);
    const backlit = diffuse(room + weight * window);
    const factor = 1 + (CURTAIN_TRANSMITTANCE * window) / room;
    expect(backlit / diffuse(room)).toBeCloseTo(factor, 6);
    expect(factor).toBeGreaterThan(2);
    showDaylight(window);
    expect(backlightUniforms.surfaceDaylight.value.toArray()).toEqual([window, window, window]);
  });

  it('lets no daylight through at night', () => {
    expect(daylightOnWindow(rigAt(0))).toBe(0);
    showDaylight(0);
    expect(backlightUniforms.surfaceDaylight.value.toArray()).toEqual([0, 0, 0]);
  });
});
