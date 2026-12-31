import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import {
  decodeLog,
  encodeLog,
  METER_CELLS,
  METER_FRAGMENT,
  METER_LOW,
  METER_PARS,
  METER_RANGE,
  viewKey,
} from './viewMeter';

describe("the view's own light the eye adapts to", () => {
  it('stores the log luminance in [0, 1], so an 8-bit target holds it too', () => {
    for (const stops of [-12, -6.64, -2.47, 0, 3])
      expect(decodeLog(encodeLog(stops))).toBeCloseTo(stops, 9);
    expect(encodeLog(METER_LOW - 5)).toBe(0);
    expect(encodeLog(METER_LOW + METER_RANGE + 5)).toBe(1);
  });

  it('is the mean of the log over the whole frame, in cells, as a geometric mean', () => {
    expect(METER_FRAGMENT).toContain('log2(max(dot(texture(tFrame, uv).rgb');
    expect(METER_FRAGMENT).toContain('floor(vUv * CELLS) / CELLS');
    expect(METER_PARS).toContain(`sum / ${METER_CELLS * METER_CELLS}.0`);
    expect(METER_PARS).toContain('texelFetch(tMeter, ivec2(x, y), 0)');
  });

  it("changes its key with the eye's place and heading, and ignores a jitter below a millimetre", () => {
    const camera = new PerspectiveCamera();
    camera.position.set(1, 1.6, 2);
    camera.updateMatrixWorld();
    const here = viewKey(camera);
    camera.position.x += 1e-7;
    camera.updateMatrixWorld();
    expect(viewKey(camera)).toBe(here);
    camera.rotation.y += 0.05;
    camera.updateMatrixWorld();
    expect(viewKey(camera)).not.toBe(here);
  });
});
