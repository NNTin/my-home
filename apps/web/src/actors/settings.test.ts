import { afterEach, describe, expect, it } from 'vitest';
import { PETS_KEY, storeWander, wanderWanted } from './settings';

afterEach(() => localStorage.removeItem(PETS_KEY));

describe('whether the pets wander', () => {
  it('is yes on a device that never said otherwise', () => {
    expect(wanderWanted('')).toBe(true);
  });

  it('is what the device remembered', () => {
    storeWander(false);
    expect(JSON.parse(localStorage.getItem(PETS_KEY) ?? 'null')).toEqual({ v: 1, value: 'rest' });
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

  it('ignores what is not the versioned value: a bare word, another version, a word it does not know', () => {
    for (const raw of ['rest', '"rest"', '{"v":2,"value":"rest"}', '{"v":1,"value":"dance"}']) {
      localStorage.setItem(PETS_KEY, raw);
      expect(wanderWanted(''), raw).toBe(true);
    }
    localStorage.setItem(PETS_KEY, '{"v":1,"value":"rest"}');
    expect(wanderWanted('')).toBe(false);
  });
});
