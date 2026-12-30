import { describe, expect, it } from 'vitest';
import { Color } from 'three';
import { rigBackdrop, rigFor, withSceneTime, type LightRig } from '../lighting/rig';
import { bakedSky, DAYLIGHT_BOUNCE, FULL_SUN, SUN_BOUNCE } from './bakedFrame';
import type { Vec3 } from '../geom/types';

const luma = ([r, g, b]: Vec3) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

const day = rigFor({ kind: 'eye' });
const brightness = (rig: LightRig) => luma(bakedSky(rig));

describe('the sky through the baked windows', () => {
  it('scales the unit sky by the sky’s luminance and the environment, and adds the sun’s bounce', () => {
    const noSun = { ...day, sun: { ...day.sun, intensity: 0 } };
    expect(brightness(day) / brightness(noSun)).toBeCloseTo(
      1 + SUN_BOUNCE * Math.min(1, day.sun.intensity / FULL_SUN),
      6,
    );
    const half = { ...noSun, environment: noSun.environment / 2 };
    expect(brightness(half)).toBeCloseTo(brightness(noSun) / 2, 6);
    const { r, g, b } = new Color(rigBackdrop(noSun, true).top);
    expect(brightness(noSun)).toBeCloseTo(luma([r, g, b]) * noSun.environment, 6);
  });

  it('brings the daylight in warm, as the floor and the walls bounce it, not in the sky’s blue', () => {
    const [r, g, b] = bakedSky(day);
    const [wr, wg, wb] = DAYLIGHT_BOUNCE;
    expect(r).toBeGreaterThan(b);
    expect(g / r).toBeCloseTo(wg / wr, 6);
    expect(b / r).toBeCloseTo(wb / wr, 6);
  });

  it('dims the windows at night and needs no rebake for it: only the uniform changes', () => {
    const noon = withSceneTime(day, { day: Date.UTC(2026, 5, 21), minute: 780, offset: 0 }, 0);
    const night = withSceneTime(day, { day: Date.UTC(2026, 5, 21), minute: 60, offset: 0 }, 0);
    expect(brightness(night)).toBeLessThan(brightness(noon) * 0.2);
  });
});
