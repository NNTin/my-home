import { afterEach, describe, expect, it } from 'vitest';
import { measured, sceneSteps } from './sceneSteps';

afterEach(() => performance.clearMeasures());

describe('the scene build steps', () => {
  it('counts each run of a step and adds its time, and leaves other measures alone', () => {
    expect(sceneSteps()).toEqual({});
    expect(measured('house', () => 'built')).toBe('built');
    measured('shell', () => undefined);
    measured('shell', () => undefined);
    performance.measure('frame', { start: 0, end: 5 });
    performance.measure('scene:walk', { start: 10, end: 14 });
    performance.measure('scene:walk', { start: 20, end: 22.5 });
    const steps = sceneSteps();
    expect(Object.keys(steps).sort()).toEqual(['house', 'shell', 'walk']);
    expect(steps.house?.runs).toBe(1);
    expect(steps.shell?.runs).toBe(2);
    expect(steps.walk).toEqual({ runs: 2, ms: 6.5 });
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
