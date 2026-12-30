import { ACTOR_STATES } from '@my-home/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';
import { playingFor, clipTime } from './clips';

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

describe('locating a frame in a clip', () => {
  it('lets idle loop and seeks directly into a jump or a rest transition', () => {
    const sample = { distance: 0, progress: 0.75 };
    expect(clipTime({ seconds: 4, loop: true }, sample)).toBeUndefined();
    expect(clipTime({ seconds: 0.8, loop: false }, sample)).toBeCloseTo(0.6);
  });
  it('returns to the same phase after whole strides, regardless of frame time', async () => {
    const clip = { seconds: 0.52, strideMetres: 0.36, loop: true };
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: 1, max: 359 }),
        (steps, mm) => {
          const distance = steps * clip.strideMetres + mm / 1000;
          expect(clipTime(clip, { distance, progress: 0 })).toBeCloseTo(
            (clip.seconds * mm) / 360,
            6,
          );
        },
      ),
      propertyConfig(),
    );
  });
});
