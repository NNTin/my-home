import { afterEach, describe, expect, it } from 'vitest';
import { PETS_KEY, storeWander, wanderWanted } from './settings';

afterEach(() => localStorage.removeItem(PETS_KEY));

describe('whether the pets wander', () => {
  it('is yes on a device that never said otherwise', () => {
    expect(wanderWanted('')).toBe(true);
  });

  it('is what the device remembered', () => {
    storeWander(false);
    expect(localStorage.getItem(PETS_KEY)).toBe('rest');
    expect(wanderWanted('')).toBe(false);
    storeWander(true);
    expect(wanderWanted('')).toBe(true);
  });

  it('is what the address asks for, for this visit, whatever was remembered', () => {
    storeWander(true);
    expect(wanderWanted('?pets=rest')).toBe(false);
    storeWander(false);
    expect(wanderWanted('?pets=wander')).toBe(true);
    expect(wanderWanted('?pets=dance')).toBe(false);
  });

  it('ignores a value it does not know in the storage', () => {
    localStorage.setItem(PETS_KEY, 'dance');
    expect(wanderWanted('')).toBe(true);
  });
});
