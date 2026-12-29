import { describe, expect, it } from 'vitest';
import type { LampRoom } from './lamps';
import {
  interiorAmbient,
  interiorBoxes,
  interiorScales,
  NIGHT_AMBIENT,
  UNLIT_SHARE,
} from './interiorAmbient';
import { INTERIOR_SLOTS } from '../graphics/roomBounds';
import { environmentIntensity, rigFor, withSceneTime } from './rig';
import { atSceneMinute, homeTime } from './sceneTime';

const room = (id: string, outline: [number, number][], floor = 0): LampRoom => ({
  id,
  levelId: floor > 0 ? 'og' : 'eg',
  outline,
  floor,
  ceiling: floor + 2.5,
});

const living = room('living', [
  [0, 0],
  [6, 0],
  [6, 2],
  [2, 2],
  [2, 6],
  [0, 6],
]);
const hall = room('hall', [
  [6.2, 0],
  [9, 0],
  [9, 2],
  [6.2, 2],
]);

const daylight = rigFor({ kind: 'free' });
const spring = homeTime(Date.UTC(2026, 2, 20, 11));
const at = (minute: number) => withSceneTime(daylight, atSceneMinute(spring, minute), 0);

describe('the interior ambient', () => {
  it('boxes each room by its outline, the smallest first, at most the slots there are', () => {
    expect(interiorBoxes([living, hall])).toEqual([
      { id: 'hall', min: [6.2, 0, 0], max: [9, 2.5, 2] },
      { id: 'living', min: [0, 0, 0], max: [6, 2.5, 6] },
    ]);
    const many = Array.from({ length: 40 }, (_, n) =>
      room(`r${n}`, [
        [n, 0],
        [n + 1, 0],
        [n + 1, 1],
        [n, 1],
      ]),
    );
    expect(interiorBoxes(many)).toHaveLength(INTERIOR_SLOTS);
  });

  it('lights a room the same at every eye position and every time of day: only its lamps and the level change it', () => {
    const boxes = interiorBoxes([living, hall]);
    const lit = new Set(['living']);
    const shown = (rig: ReturnType<typeof at>, underCeiling: boolean) => {
      const fill = environmentIntensity(rig, underCeiling);
      return interiorScales(boxes, { rig, ambient: 'readable', lit, fill }).map((s) => s * fill);
    };
    const noon = shown(at(720), true);
    for (const minute of [0, 360, 1170, 1439])
      for (const underCeiling of [true, false]) {
        const light = shown(at(minute), underCeiling);
        light.forEach((value, slot) => expect(value).toBeCloseTo(noon[slot] ?? NaN, 10));
      }
    const [hallLight, livingLight] = noon;
    expect(hallLight).toBeCloseTo((livingLight ?? NaN) * UNLIT_SHARE, 10);
    expect(livingLight).toBeCloseTo(interiorAmbient(at(720), 'readable', true), 10);
  });

  it('is subtle at 0.4 of readable, and nothing when off or without the environment light', () => {
    expect(NIGHT_AMBIENT).toEqual({ readable: 1, subtle: 0.4, off: 0 });
    const boxes = interiorBoxes([living]);
    const lit = new Set(['living']);
    const rig = at(1170);
    expect(interiorScales(boxes, { rig, ambient: 'off', lit, fill: 0.3 })).toEqual([0]);
    expect(interiorScales(boxes, { rig, ambient: 'readable', lit, fill: 0 })).toEqual([0]);
    expect(interiorAmbient(rig, 'subtle', true)).toBeCloseTo(
      0.4 * interiorAmbient(rig, 'readable', true),
      10,
    );
  });
});
