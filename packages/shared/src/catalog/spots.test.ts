import { describe, expect, it } from 'vitest';
import { furnitureSize } from '../model/fit';
import { isSeat } from '../model/agent-spots';
import { catalog } from './catalog';
import { defaultParams } from './effective';
import {
  inFront,
  onTheSeat,
  seatsAlong,
  seatsAround,
  seatsOnIt,
  SPOT_ACTIVITIES,
  SPOT_POSTURES,
  SPOT_REACH,
} from './spots';

const cm = (value: number) => Math.round(value * 100) / 100 + 0;

describe('agent spots of a catalogue type', () => {
  it('stands one in front of a piece, facing it', () => {
    expect(inFront('stand', 'browse')({ width: 0.9, depth: 0.3 })).toEqual([
      { at: [0, 0.15 + SPOT_REACH], yaw: 0, posture: 'stand', activity: 'browse' },
    ]);
  });

  it('sits one on a seat, facing the seat front', () => {
    expect(onTheSeat('read')({})).toEqual([
      { at: [0, 0], yaw: Math.PI, posture: 'sit', activity: 'read' },
    ]);
  });

  it('seats a table round all four sides, a seat to every 0.6 m', () => {
    const spots = seatsAround('meet')({ width: 1.8, depth: 1.1 });
    expect(spots.map((s) => [cm(s.at[0]), cm(s.at[1]), s.yaw])).toEqual([
      [-0.6, 0.9, 0],
      [0, 0.9, 0],
      [0.6, 0.9, 0],
      [-0.6, -0.9, Math.PI],
      [0, -0.9, Math.PI],
      [0.6, -0.9, Math.PI],
      [1.25, 0, Math.PI / 2],
      [-1.25, 0, -Math.PI / 2],
    ]);
    expect(seatsAround('eat')({ width: 1.6, depth: 0.5 })).toHaveLength(4);
    expect(seatsAlong(0.3)).toBe(1);
  });

  it('seats a sofa along its seat, inside its arms', () => {
    const spots = seatsOnIt('idle')({ width: 2, depth: 0.9 });
    expect(spots.map((s) => s.at[0].toFixed(3))).toEqual(['-0.425', '0.425']);
    expect(spots.every((s) => s.at[1] === 0.15 && s.posture === 'sit')).toBe(true);
  });

  it.each(catalog.types.filter((t) => t.spots).map((t) => [t.id, t] as const))(
    'gives %s spots from the vocabulary, off the piece unless it is a seat',
    (_id, type) => {
      const values = defaultParams(type);
      const spots = type.spots?.(values) ?? [];
      const { width, depth } = furnitureSize(values);
      expect(spots.length).toBeGreaterThan(0);
      for (const spot of spots) {
        expect(SPOT_POSTURES).toContain(spot.posture);
        expect(SPOT_ACTIVITIES).toContain(spot.activity);
        expect(Number.isFinite(spot.yaw)).toBe(true);
        const off = Math.abs(spot.at[0]) >= width / 2 || Math.abs(spot.at[1]) >= depth / 2;
        expect(off || isSeat(type)).toBe(true);
      }
    },
  );
});
