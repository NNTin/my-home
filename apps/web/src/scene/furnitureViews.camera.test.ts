import { EMEET_PIXY_CAMERA } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { furniture } from '../catalog/furniture';
import { placedCamera } from './furnitureViews';

describe("a placed camera's view", () => {
  it('carries its capability and the home position of its placement, the same for the same use', () => {
    const at = furniture.resolve('electric.emeet-pixy', { homePan: -40, homeTilt: 15 });
    expect(placedCamera(at)).toEqual({
      capability: EMEET_PIXY_CAMERA,
      home: { pan: -40, tilt: 15, zoom: 1 },
    });
    expect(placedCamera(at)).toBe(placedCamera(at));
    expect(placedCamera(furniture.resolve('electric.emeet-pixy'))?.home).toEqual({
      pan: 0,
      tilt: 0,
      zoom: 1,
    });
  });

  it('is no camera for a piece that is none', () => {
    expect(placedCamera(furniture.resolve('furniture.desk'))).toBeUndefined();
    expect(placedCamera(undefined)).toBeUndefined();
  });
});
