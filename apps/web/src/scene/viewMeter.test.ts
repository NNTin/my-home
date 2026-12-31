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
  meterTap,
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
    expect(METER_FRAGMENT).toContain('log2(max(dot(shown, vec3(');
    expect(METER_FRAGMENT).toContain('floor(vUv * CELLS) / CELLS');
    expect(METER_PARS).toContain(`sum / ${METER_CELLS * METER_CELLS}.0`);
    expect(METER_PARS).toContain('texelFetch(tMeter, ivec2(x, y), 0)');
  });

  it('reads an uncovered tap as the sky behind it, not as black', () => {
    const sky = [0.6, 0.7, 0.9] as const;
    const ground = [0.2, 0.2, 0.2] as const;
    const luma = (c: readonly number[]) =>
      0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0);
    expect(meterTap([0, 0, 0], 0, 1, sky, ground)).toBeCloseTo(Math.log2(luma(sky)), 9);
    expect(meterTap([0, 0, 0], 0, 0, sky, ground)).toBeCloseTo(Math.log2(luma(ground)), 9);
    expect(meterTap([0, 0, 0], 0, 1, sky, ground)).toBeGreaterThan(-3);
  });

  it('reads a partly covered edge as the frame over the backdrop, and a covered tap as the frame', () => {
    const sky = [0.8, 0.8, 0.8] as const;
    const wall = 0.1;
    expect(meterTap([wall / 2, wall / 2, wall / 2], 0.5, 1, sky, sky)).toBeCloseTo(
      Math.log2(wall / 2 + 0.4),
      9,
    );
    expect(meterTap([wall, wall, wall], 1, 1, sky, sky)).toBeCloseTo(Math.log2(wall), 9);
  });

  it('sees the backdrop where the frame leaves it uncovered, as the output pass shows it', () => {
    expect(METER_FRAGMENT).toContain(
      'frame.rgb + (1.0 - clamp(frame.a, 0.0, 1.0)) * mix(meterBottom, meterTop, uv.y)',
    );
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
