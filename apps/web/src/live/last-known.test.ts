import { describe, expect, it } from 'vitest';
import { age, isLastKnown } from './last-known';

const SEEN = '2026-12-15T19:00:00.000Z';
const later = (ms: number) => Date.parse(SEEN) + ms;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('the age of a last known place', () => {
  it('is "just now" for the first minute, also when the viewer’s clock runs behind', () => {
    expect(age(SEEN, later(0))).toBe('just now');
    expect(age(SEEN, later(MINUTE - 1))).toBe('just now');
    expect(age(SEEN, later(-5 * MINUTE))).toBe('just now');
    expect(age('not a time', later(0))).toBe('just now');
  });

  it('counts whole minutes, then whole hours, then whole days', () => {
    expect(age(SEEN, later(MINUTE))).toBe('1 min ago');
    expect(age(SEEN, later(59 * MINUTE + 59_000))).toBe('59 min ago');
    expect(age(SEEN, later(HOUR))).toBe('1 h ago');
    expect(age(SEEN, later(DAY - 1))).toBe('23 h ago');
    expect(age(SEEN, later(DAY))).toBe('1 day ago');
    expect(age(SEEN, later(2 * DAY - 1))).toBe('1 day ago');
    expect(age(SEEN, later(9 * DAY))).toBe('9 days ago');
  });

  it('belongs to a marker whose quality says last-known, and to no other', () => {
    expect(isLastKnown({ state: 'last-known' })).toBe(true);
    expect(isLastKnown({ state: 'limited' })).toBe(false);
    expect(isLastKnown({ state: 'tracking', confidence: 0.4 })).toBe(false);
    expect(isLastKnown(undefined)).toBe(false);
  });
});
