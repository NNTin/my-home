import { describe, expect, it } from 'vitest';
import { actorLevel } from './levels';

const view = {
  levels: [
    { id: 'souterrain', index: 0, elevation: -2.6 },
    { id: 'ground', index: 1, elevation: 0 },
  ],
  maxLevelIndex: 1,
  hiddenLevels: [],
};

describe('the level of an actor', () => {
  it('is shown on a level in view, at its floor', () => {
    expect(actorLevel('souterrain', view)).toEqual({ shown: true, elevation: -2.6 });
  });

  it('is hidden above the cutaway, on a hidden level and on a level the home does not have', () => {
    expect(actorLevel('ground', { ...view, maxLevelIndex: 0 }).shown).toBe(false);
    expect(actorLevel('ground', { ...view, hiddenLevels: ['ground'] }).shown).toBe(false);
    expect(actorLevel('attic', view)).toEqual({ shown: false, elevation: 0 });
  });
});
