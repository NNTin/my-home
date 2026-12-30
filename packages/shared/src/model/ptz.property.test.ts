import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../test-fixtures/property';
import { EMEET_PIXY_CAMERA as PIXY } from '../catalog/camera';
import { fovAt, lensPose } from './ptz';

const DEG = 180 / Math.PI;

const zoomArb = fc.double({ min: PIXY.zoom[0], max: PIXY.zoom[1], noNaN: true });
const stateArb = fc.record({
  pan: fc.double({ min: PIXY.pan[0], max: PIXY.pan[1], noNaN: true }),
  tilt: fc.double({ min: PIXY.tilt[0], max: 89, noNaN: true }),
  zoom: zoomArb,
});
const placementArb = fc.record({
  position: fc.tuple(
    fc.double({ min: -20, max: 20, noNaN: true }),
    fc.double({ min: 0, max: 6, noNaN: true }),
    fc.double({ min: -20, max: 20, noNaN: true }),
  ),
  rotationY: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
});

const wrapped = (degrees: number) => {
  const turn = ((degrees % 360) + 540) % 360;
  return turn - 180;
};

describe('PTZ properties', () => {
  it('narrows the field of view as the zoom rises', async () => {
    await fc.assert(
      fc.property(zoomArb, zoomArb, (a, b) => {
        fc.pre(Math.abs(a - b) > 1e-6);
        const [low, high] = a < b ? [a, b] : [b, a];
        const [wide, narrow] = [fovAt(low, PIXY), fovAt(high, PIXY)];
        expect(narrow.horizontal).toBeLessThan(wide.horizontal);
        expect(narrow.vertical).toBeLessThan(wide.vertical);
      }),
      propertyConfig(),
    );
  });

  it('gives back its pan and tilt from the lens’s forward, in the placement’s frame', async () => {
    await fc.assert(
      fc.property(placementArb, stateArb, (placement, state) => {
        const { forward, right, up } = lensPose(placement, state, PIXY);
        const [x, y, z] = forward;
        const facing = Math.atan2(x, z) * DEG - placement.rotationY * DEG;
        expect(wrapped(-facing - state.pan)).toBeCloseTo(0, 6);
        expect(Math.asin(y) * DEG).toBeCloseTo(state.tilt, 6);
        expect(Math.hypot(...forward)).toBeCloseTo(1, 9);
        expect(forward[0] * up[0] + forward[1] * up[1] + forward[2] * up[2]).toBeCloseTo(0, 9);
        expect(right[1]).toBeCloseTo(0, 9);
      }),
      propertyConfig(),
    );
  });
});
