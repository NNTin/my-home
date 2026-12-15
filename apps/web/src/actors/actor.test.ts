import { LevelId } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { actorOf, atRest } from './actor';

const point = (x: number, z: number) => ({
  x: { value: x, source: 'mock' as const },
  z: { value: z, source: 'mock' as const },
});

describe('an actor of the home', () => {
  const listed = {
    id: 'chili',
    name: 'Chili',
    model: 'cat.chili' as const,
    rest: {
      levelId: LevelId.parse('souterrain'),
      at: point(1, 2),
      yaw: { value: 90, source: 'mock' as const },
      state: 'lie' as const,
    },
  };

  it('is read from the plan point of the home file, its yaw from degrees', () => {
    expect(actorOf(listed)).toEqual({
      id: 'chili',
      name: 'Chili',
      model: 'cat.chili',
      rest: { levelId: LevelId.parse('souterrain'), x: 1, z: 2, yaw: Math.PI / 2, state: 'lie' },
    });
  });

  it('is shown at its resting place, still, until something moves it', () => {
    expect(atRest(actorOf(listed))).toEqual({
      id: 'chili',
      name: 'Chili',
      model: 'cat.chili',
      levelId: LevelId.parse('souterrain'),
      x: 1,
      z: 2,
      yaw: Math.PI / 2,
      state: 'lie',
      moving: false,
    });
  });
});
