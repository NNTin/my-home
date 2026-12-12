import { ACTOR_STATES } from '@my-home/shared';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';
import { playingFor, timeScale } from './clips';

const row = {
  poses: { stand: { triangles: 1, size: [1, 1, 1] }, sit: { triangles: 1, size: [1, 1, 1] } },
  states: {
    idle: { pose: 'stand', clip: 'idle' },
    walk: { pose: 'stand', clip: 'walk' },
    sit: { pose: 'sit' },
  },
};

describe('the pose and clip of a state', () => {
  it('are the ones the model names', () => {
    expect(playingFor(row, 'walk')).toEqual({ pose: 'stand', clip: 'walk' });
    expect(playingFor(row, 'sit')).toEqual({ pose: 'sit', clip: undefined });
  });

  it('fall back to idle for a state the model does not have', () => {
    expect(playingFor(row, 'run')).toEqual({ pose: 'stand', clip: 'idle' });
    expect(playingFor(row, 'lie')).toEqual({ pose: 'stand', clip: 'idle' });
  });

  it('fall back to the first pose, still, when the named pose is not there', () => {
    const broken = { poses: row.poses, states: { idle: { pose: 'gone', clip: 'idle' } } };
    expect(playingFor(broken, 'idle')).toEqual({ pose: 'stand', clip: undefined });
    expect(() => playingFor({ poses: {}, states: {} }, 'idle')).toThrow('without a pose');
  });

  it('exist for every state', () => {
    for (const state of ACTOR_STATES) expect(row.poses).toHaveProperty(playingFor(row, state).pose);
  });
});

describe('the time scale of a clip', () => {
  it('plays a looped clip at the speed of the ground', () => {
    expect(timeScale({ seconds: 0.72, strideMetres: 0.5 }, 0.5 / 0.72)).toBeCloseTo(1);
    expect(timeScale({ seconds: 0.72, strideMetres: 0.5 }, 0)).toBe(0);
  });

  it('plays a clip without a stride, and no clip, at its own speed', () => {
    expect(timeScale({ seconds: 4 }, 3)).toBe(1);
    expect(timeScale(undefined, 3)).toBe(1);
  });

  it('grows with the speed and is never negative', () => {
    const speed = fc.double({ min: -2, max: 5, noNaN: true });
    fc.assert(
      fc.property(speed, speed, (a, b) => {
        const clip = { seconds: 0.72, strideMetres: 0.5 };
        const [slow, fast] = [Math.min(a, b), Math.max(a, b)];
        expect(timeScale(clip, slow)).toBeLessThanOrEqual(timeScale(clip, fast));
        expect(timeScale(clip, slow)).toBeGreaterThanOrEqual(0);
      }),
      propertyConfig(),
    );
  });
});
