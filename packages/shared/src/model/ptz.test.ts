import { describe, expect, it } from 'vitest';
import { EMEET_PIXY_CAMERA as PIXY } from '../catalog/camera';
import { clampPtz, fovAt, homePtz, lensPose, PtzState, ptzWithin, REST_PTZ } from './ptz';

const AT_ORIGIN = { position: [0, 0, 0] as const, rotationY: 0 };

describe('a PTZ state', () => {
  it('is pan, tilt and zoom, and the schema of a camera refuses one beyond its limits', () => {
    expect(PtzState.parse({ pan: 10, tilt: -5, zoom: 1.2 })).toEqual({
      pan: 10,
      tilt: -5,
      zoom: 1.2,
    });
    expect(PtzState.safeParse({ pan: 0, tilt: 0, zoom: 0 }).success).toBe(false);
    expect(PtzState.safeParse({ pan: 0, tilt: 0, zoom: 1, roll: 0 }).success).toBe(false);
    const within = ptzWithin(PIXY);
    expect(within.safeParse({ pan: 150, tilt: 90, zoom: 1.5 }).success).toBe(true);
    expect(within.safeParse({ pan: -150, tilt: -80, zoom: 1 }).success).toBe(true);
    for (const outside of [
      { pan: 151, tilt: 0, zoom: 1 },
      { pan: 0, tilt: -81, zoom: 1 },
      { pan: 0, tilt: 91, zoom: 1 },
      { pan: 0, tilt: 0, zoom: 1.6 },
      { pan: 0, tilt: 0, zoom: 0.9 },
    ]) {
      expect(within.safeParse(outside).success, JSON.stringify(outside)).toBe(false);
    }
  });

  it('clamps to the limits', () => {
    expect(clampPtz({ pan: 400, tilt: -120, zoom: 3 }, PIXY)).toEqual({
      pan: 150,
      tilt: -80,
      zoom: 1.5,
    });
    expect(clampPtz({ pan: -20, tilt: 30, zoom: 1.2 }, PIXY)).toEqual({
      pan: -20,
      tilt: 30,
      zoom: 1.2,
    });
  });

  it('starts at the home position of the placement, or at rest without one', () => {
    expect(homePtz(PIXY, {})).toEqual(REST_PTZ);
    expect(homePtz(PIXY, { homePan: -40, homeTilt: 15, homeZoom: 1.25 })).toEqual({
      pan: -40,
      tilt: 15,
      zoom: 1.25,
    });
    expect(homePtz(PIXY, { homePan: 999, homeTilt: 'up', homeZoom: 1 })).toEqual({
      pan: 150,
      tilt: 0,
      zoom: 1,
    });
  });
});

describe('the field of view', () => {
  it('reads 73° as the diagonal at 16:9, and narrows with the digital zoom', () => {
    const wide = fovAt(1, PIXY);
    expect(wide.diagonal).toBeCloseTo(73, 6);
    expect(Math.abs(wide.horizontal - 65.7)).toBeLessThan(0.1);
    expect(Math.abs(wide.vertical - 39.9)).toBeLessThan(0.1);
    const zoomed = fovAt(1.5, PIXY);
    expect(Math.abs(zoomed.horizontal - 46.6)).toBeLessThan(0.1);
    expect(Math.abs(zoomed.vertical - 27.2)).toBeLessThan(0.1);
  });
});

describe('the lens pose', () => {
  it('looks out of the front of the placement at rest, from the lens node', () => {
    const pose = lensPose(AT_ORIGIN, REST_PTZ, PIXY);
    expect(pose.forward[2]).toBeCloseTo(1);
    expect(pose.up[1]).toBeCloseTo(1);
    expect(pose.right[0]).toBeCloseTo(-1);
    expect(pose.position[0]).toBeCloseTo(0);
    expect(pose.position[1]).toBeCloseTo(0.0772);
    expect(pose.position[2]).toBeCloseTo(0.0269);
  });

  it('pans clockwise seen from above and tilts up, about the head’s own pivots', () => {
    const right = lensPose(AT_ORIGIN, { pan: 90, tilt: 0, zoom: 1 }, PIXY);
    expect(right.forward[0]).toBeCloseTo(-1);
    expect(right.position[0]).toBeCloseTo(-0.0269);
    const up = lensPose(AT_ORIGIN, { pan: 0, tilt: 90, zoom: 1 }, PIXY);
    expect(up.forward[1]).toBeCloseTo(1);
    expect(up.position[1]).toBeCloseTo(0.0779 + (0.0269 - 0.0103));
    expect(up.position[2]).toBeCloseTo(0.0103 - (0.0772 - 0.0779));
  });

  it('turns and moves with the placement', () => {
    const placed = { position: [2, 0.75, -1] as const, rotationY: Math.PI / 2 };
    const pose = lensPose(placed, REST_PTZ, PIXY);
    expect(pose.forward[0]).toBeCloseTo(1);
    expect(pose.position[0]).toBeCloseTo(2.0269);
    expect(pose.position[1]).toBeCloseTo(0.8272);
    expect(pose.position[2]).toBeCloseTo(-1);
  });
});
