import { describe, expect, it } from 'vitest';
import { rigBackdrop, rigFor, withSceneTime } from './rig';
import {
  atSceneMinute,
  clockMinute,
  clockText,
  homeTime,
  solarDirection,
  wrapMinute,
} from './sceneTime';

const winter = homeTime(Date.UTC(2026, 0, 15, 11));
const summer = homeTime(Date.UTC(2026, 6, 15, 11));
const studio = rigFor({ kind: 'free' });

describe('scene time', () => {
  it('uses the home civil date and daylight saving time', () => {
    expect(winter).toMatchObject({ minute: 720, offset: 60 });
    expect(summer).toMatchObject({ minute: 780, offset: 120 });
    expect(homeTime(Date.UTC(2026, 6, 15, 22, 10))).toEqual({
      day: Date.UTC(2026, 6, 16),
      minute: 10,
      offset: 120,
    });
    const transition = homeTime(Date.UTC(2026, 2, 29, 0));
    expect(atSceneMinute(transition, 13 * 60).offset).toBe(120);
  });

  it('formats and validates 24-hour times and wraps edits across midnight', () => {
    expect(clockText(70)).toBe('01:10');
    expect(clockMinute('22:10')).toBe(1330);
    expect(clockMinute('24:00')).toBeUndefined();
    expect(clockMinute('12:60')).toBeUndefined();
    expect(wrapMinute(-1)).toBe(1439);
    expect(wrapMinute(1440)).toBe(0);
  });

  it('rotates sunlight with model north and rises higher in summer', () => {
    const noon = solarDirection(summer, 0);
    const turned = solarDirection(summer, 90);
    expect(turned[0]).toBeCloseTo(-noon[2]);
    expect(turned[2]).toBeCloseTo(noon[0]);
    expect(noon[1]).toBeGreaterThan(solarDirection(winter, 0)[1]);
    expect(solarDirection(atSceneMinute(summer, 8 * 60), 0)[0]).toBeGreaterThan(0);
    expect(solarDirection(atSceneMinute(summer, 17 * 60), 0)[0]).toBeLessThan(0);
  });

  it('scales the existing rig through dusk and uses mirrored moonlight at night', () => {
    const nightTime = atSceneMinute(summer, 0);
    const day = withSceneTime(studio, summer, 0);
    const night = withSceneTime(studio, nightTime, 0);
    expect(night.sun.direction).toEqual(solarDirection(nightTime, 0).map((axis) => -axis));
    expect(night.sun.intensity).toBeGreaterThan(0);
    expect(night.sun.intensity).toBeLessThan(day.sun.intensity);
    expect(night.environment).toBeLessThan(day.environment);
    expect(night.lamps.intensity).toBeGreaterThan(day.lamps.intensity);
    expect(rigBackdrop(night, false)).not.toEqual(rigBackdrop(day, false));
    expect(rigBackdrop({ ...night, backdrop: 'studio-light' }, false).top).toBe('#ffffff');
  });
});
