import { describe, expect, it } from 'vitest';
import type { WalkTop } from '../keys/escape';
import { topWalkLayer, walkOpen, type WalkOpen, type WalkShown } from './walkLayers';

const closed: WalkOpen = {
  capture: false,
  viewfinder: false,
  calibrate: false,
  requests: false,
  options: false,
};

const order: readonly (readonly [WalkTop, keyof WalkOpen])[] = [
  ['task', 'capture'],
  ['viewfinder', 'viewfinder'],
  ['calibrate', 'calibrate'],
  ['requests', 'requests'],
  ['options', 'options'],
];

describe('topWalkLayer', () => {
  it('is nothing when nothing of Walk is open', () => {
    expect(topWalkLayer(closed)).toBeUndefined();
  });

  it.each(order)('is %s when it alone is open', (top, key) => {
    expect(topWalkLayer({ ...closed, [key]: true })).toBe(top);
  });

  it('is the higher of any two open layers', () => {
    order.forEach(([top, key], i) => {
      for (const [, below] of order.slice(i + 1))
        expect(topWalkLayer({ ...closed, [key]: true, [below]: true })).toBe(top);
    });
  });
});

describe('walkOpen', () => {
  const nothing: WalkShown = {
    photo: false,
    viewfinder: false,
    sensors: false,
    calibrating: false,
    listed: false,
    requests: 0,
    options: false,
  };

  it('has nothing open in a fresh Walk', () => {
    expect(walkOpen(nothing)).toEqual(closed);
  });

  it('has the list open only while there is a request to list', () => {
    expect(walkOpen({ ...nothing, listed: true, requests: 2 }).requests).toBe(true);
    expect(walkOpen({ ...nothing, listed: true }).requests).toBe(false);
    expect(walkOpen({ ...nothing, requests: 2 }).requests).toBe(false);
  });

  it('has the calibration open only with the sensors', () => {
    expect(walkOpen({ ...nothing, sensors: true, calibrating: true }).calibrate).toBe(true);
    expect(walkOpen({ ...nothing, calibrating: true }).calibrate).toBe(false);
  });

  it('has a photo just taken in place of the list and the calibration', () => {
    const open = walkOpen({
      ...nothing,
      photo: true,
      sensors: true,
      calibrating: true,
      listed: true,
      requests: 1,
      options: true,
    });
    expect(open).toEqual({ ...closed, capture: true, options: true });
    expect(topWalkLayer(open)).toBe('task');
  });
});
