import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetSceneSteps, measured, sceneSteps } from './sceneSteps';

afterEach(() => {
  forgetSceneSteps();
  performance.clearMeasures();
  vi.restoreAllMocks();
});

describe('the scene build steps', () => {
  it('counts each run of a step and adds its time', () => {
    expect(sceneSteps()).toEqual({});
    const times = [10, 14, 20, 22.5, 30, 31];
    vi.spyOn(performance, 'now').mockImplementation(() => times.shift() ?? 0);
    expect(measured('walk', () => 'built')).toBe('built');
    measured('walk', () => undefined);
    measured('house', () => undefined);
    expect(sceneSteps()).toEqual({ walk: { runs: 2, ms: 6.5 }, house: { runs: 1, ms: 1 } });
  });

  it('leaves each step as a measure for the browser’s own tools', () => {
    measured('shell', () => undefined);
    measured('shell', () => undefined);
    expect(performance.getEntriesByName('scene:shell', 'measure')).toHaveLength(2);
  });

  it('counts on a page whose clock is held, where the browser keeps no measures', () => {
    vi.spyOn(performance, 'measure').mockReturnValue(performance.measure('held'));
    vi.spyOn(performance, 'now').mockReturnValue(1234);
    measured('house', () => undefined);
    expect(performance.getEntriesByName('scene:house')).toHaveLength(0);
    expect(sceneSteps()).toEqual({ house: { runs: 1, ms: 0 } });
  });

  it('hands out a copy: a reader cannot change the counts', () => {
    measured('house', () => undefined);
    const read = sceneSteps();
    if (read.house) read.house.runs = 9;
    expect(sceneSteps().house?.runs).toBe(1);
  });

  it('measures a step that throws, and lets the error through', () => {
    expect(() =>
      measured('walk', () => {
        throw new Error('no floor');
      }),
    ).toThrow('no floor');
    expect(sceneSteps().walk?.runs).toBe(1);
  });
});
