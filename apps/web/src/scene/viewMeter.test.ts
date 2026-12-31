import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { ADAPT_KEY, ADAPT_LIMIT, adaptedStops } from './adaptation';

const grey = (mean: number): [number, number, number] => {
  const dc = mean / 0.282095;
  return [dc, dc, dc];
};
import {
  decodeLog,
  encodeLog,
  METER_CELLS,
  METER_FRAGMENT,
  METER_LOW,
  METER_PARS,
  METER_RANGE,
  meterFloor,
  meteredStops,
  meterTap,
  type Tap,
  viewKey,
} from './viewMeter';

describe("the view's own light the eye adapts to", () => {
  it('stores the log luminance in [0, 1], so an 8-bit target holds it too', () => {
    for (const stops of [-12, -6.64, -2.47, 0, 3])
      expect(decodeLog(encodeLog(stops))).toBeCloseTo(stops, 9);
    expect(encodeLog(METER_LOW - 5)).toBe(0);
    expect(encodeLog(METER_LOW + METER_RANGE + 5)).toBe(1);
  });

  it('is the log of the mean light over the whole frame, as the light check measures it', () => {
    expect(METER_FRAGMENT).toContain('sum += max(dot(shown, vec3(');
    expect(METER_FRAGMENT).toContain('log2(max(sum / (TAPS * TAPS), meterFloor))');
    expect(METER_FRAGMENT).toContain('floor(vUv * CELLS) / CELLS');
    expect(METER_PARS).toContain('sum += exp2(texelFetch(tMeter, ivec2(x, y), 0).r');
    expect(METER_PARS).toContain(`log2(sum / ${METER_CELLS * METER_CELLS}.0)`);
  });

  describe('a kitchen at dusk, mostly dark, with a bright doorway', () => {
    const backdrop = { top: [0.6, 0.6, 0.6] as const, bottom: [0.6, 0.6, 0.6] as const };
    const tap = (light: number): Tap => ({ rgb: [light, light, light], a: 1, y: 0.5 });
    const sky: Tap = { rgb: [0, 0, 0], a: 0, y: 0.7 };
    const frame = (skyShare: number): Tap[] => {
      const taps: Tap[] = [];
      for (let i = 0; i < 100; i++) {
        if (i < 5) taps.push(tap(0));
        else if (i < 20) taps.push(tap(0.2));
        else if (i < 100 - Math.round(skyShare * 100)) taps.push(tap(0.05));
        else taps.push(sky);
      }
      return taps;
    };
    const rooms = [{ dc: grey(0.06), weight: 1 }];
    const lift = (view: number) => adaptedStops(rooms, ADAPT_KEY, { view });
    const geometric = (taps: readonly Tap[]) =>
      taps.reduce((sum, { rgb, a, y }) => sum + meterTap(rgb, a, y, backdrop), 0) / taps.length;

    it('leaves the lift off the limit, where the mean of the logs pinned it', () => {
      expect(lift(geometric(frame(0)))).toBe(ADAPT_LIMIT);
      const metered = lift(meteredStops(frame(0), backdrop));
      expect(metered).toBeLessThan(ADAPT_LIMIT - 0.1);
      expect(metered).toBeGreaterThan(0);
    });

    it('lowers the lift smoothly as the doorway fills more of the view', () => {
      let before = lift(meteredStops(frame(0), backdrop));
      for (let share = 0.01; share <= 0.2; share += 0.01) {
        const now = lift(meteredStops(frame(share), backdrop));
        expect(now).toBeLessThan(before);
        expect(before - now).toBeLessThan(0.1);
        before = now;
      }
      expect(before).toBeGreaterThan(-ADAPT_LIMIT);
    });
  });

  it('reads an uncovered tap as the sky behind it, not as black', () => {
    const sky = [0.6, 0.7, 0.9] as const;
    const ground = [0.2, 0.2, 0.2] as const;
    const luma = (c: readonly number[]) =>
      0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0);
    expect(meterTap([0, 0, 0], 0, 1, { top: sky, bottom: ground })).toBeCloseTo(
      Math.log2(luma(sky)),
      9,
    );
    expect(meterTap([0, 0, 0], 0, 0, { top: sky, bottom: ground })).toBeCloseTo(
      Math.log2(luma(ground)),
      9,
    );
    expect(meterTap([0, 0, 0], 0, 1, { top: sky, bottom: ground })).toBeGreaterThan(-3);
  });

  it('reads a partly covered edge as the frame over the backdrop, and a covered tap as the frame', () => {
    const sky = [0.8, 0.8, 0.8] as const;
    const wall = 0.1;
    expect(meterTap([wall / 2, wall / 2, wall / 2], 0.5, 1, { top: sky, bottom: sky })).toBeCloseTo(
      Math.log2(wall / 2 + 0.4),
      9,
    );
    expect(meterTap([wall, wall, wall], 1, 1, { top: sky, bottom: sky })).toBeCloseTo(
      Math.log2(wall),
      9,
    );
  });

  it('lowers the lift for a view with a share of sky, as an eye looking toward a window does', () => {
    const backdrop = { top: [0.9, 0.95, 1.1] as const, bottom: [0.3, 0.3, 0.3] as const };
    const room: Tap = { rgb: [0.1, 0.1, 0.1], a: 1, y: 0.5 };
    const sky: Tap = { rgb: [0, 0, 0], a: 0, y: 0.8 };
    const walls = Array.from({ length: 100 }, () => room);
    const window = [...walls.slice(0, 90), ...Array.from({ length: 10 }, () => sky)];
    const roomOnly = meteredStops(walls, backdrop);
    const withSky = meteredStops(window, backdrop);
    expect(withSky).toBeGreaterThan(roomOnly);
    expect(
      adaptedStops([{ dc: grey(0.12), weight: 1 }], ADAPT_KEY, { view: withSky }),
    ).toBeLessThan(adaptedStops([{ dc: grey(0.12), weight: 1 }], ADAPT_KEY, { view: roomOnly }));
  });

  it('keeps a black of an 8-bit frame near its resolution, not at -20 stops', () => {
    const black = { top: [0, 0, 0] as const, bottom: [0, 0, 0] as const };
    expect(meterTap([0, 0, 0], 1, 0.5, { ...black, floor: meterFloor(false) })).toBe(-8);
    expect(meterTap([0, 0, 0], 1, 0.5, { ...black, floor: meterFloor(true) })).toBe(-20);
    expect(METER_FRAGMENT).toContain('meterFloor));');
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
