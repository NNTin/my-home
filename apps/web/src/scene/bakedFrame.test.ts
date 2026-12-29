import { describe, expect, it } from 'vitest';
import { rigFor, withSceneTime, type LightRig } from '../lighting/rig';
import { bakedSky, FULL_SUN, SUN_BOUNCE } from './bakedFrame';

const day = rigFor({ kind: 'eye' });
const brightness = (rig: LightRig) => bakedSky(rig).reduce((sum, c) => sum + c, 0);

describe('the sky through the baked windows', () => {
  it('scales the unit sky by the sky colour and the environment, and adds the sun’s bounce', () => {
    const noSun = { ...day, sun: { ...day.sun, intensity: 0 } };
    expect(brightness(day) / brightness(noSun)).toBeCloseTo(
      1 + SUN_BOUNCE * Math.min(1, day.sun.intensity / FULL_SUN),
      6,
    );
    const half = { ...noSun, environment: noSun.environment / 2 };
    expect(brightness(half)).toBeCloseTo(brightness(noSun) / 2, 6);
    const [r, , b] = bakedSky(noSun);
    expect(b).toBeGreaterThan(r);
  });

  it('dims the windows at night and needs no rebake for it: only the uniform changes', () => {
    const noon = withSceneTime(day, { day: Date.UTC(2026, 5, 21), minute: 780, offset: 0 }, 0);
    const night = withSceneTime(day, { day: Date.UTC(2026, 5, 21), minute: 60, offset: 0 }, 0);
    expect(brightness(night)).toBeLessThan(brightness(noon) * 0.2);
  });
});
