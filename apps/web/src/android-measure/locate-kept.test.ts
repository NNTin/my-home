import { describe, expect, it } from 'vitest';
import {
  LOCATES_KEY,
  PENDING_KEY,
  clearPending,
  keepLocates,
  keptLocates,
  markPending,
  takeLeftover,
} from './locate-kept';

function memory() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

describe('the Locate sessions kept for the tab', () => {
  it('survive a reload of the page', () => {
    const store = memory();
    keepLocates([{ failed: 'no walk-mode start' }], store);
    expect(keptLocates(store)).toEqual([{ failed: 'no walk-mode start' }]);
  });

  it('are dropped when stored in another shape, never shown half', () => {
    const store = memory();
    store.setItem(LOCATES_KEY, '{"v":6,"outcomes":[{"supported":true},{"failed":"x"}]}');
    expect(keptLocates(store)).toEqual([{ failed: 'x' }]);
    store.setItem(LOCATES_KEY, 'not json');
    expect(keptLocates(store)).toEqual([]);
    store.setItem(LOCATES_KEY, '{"v":7,"outcomes":[]}');
    expect(keptLocates(store)).toEqual([]);
  });

  it('drops the sessions an earlier build kept, in an older shape', () => {
    const store = memory();
    const session = (fix: object, start: object) => ({
      supported: true,
      depth: {},
      map: {},
      fix,
      checks: {},
      taps: {},
      start,
      frame: {},
    });
    store.setItem(
      LOCATES_KEY,
      JSON.stringify({ v: 1, outcomes: [session({ share: null }, { inside: true })] }),
    );
    expect(keptLocates(store)).toEqual([]);
    store.setItem(
      LOCATES_KEY,
      JSON.stringify({
        v: 2,
        outcomes: [session({ share: null, tries: [] }, { inside: true, ageS: 60 })],
      }),
    );
    expect(keptLocates(store)).toEqual([]);
    store.setItem(
      LOCATES_KEY,
      JSON.stringify({
        v: 3,
        outcomes: [session({ share: null, tries: [] }, { inside: true, ageS: 60 })],
      }),
    );
    expect(keptLocates(store)).toEqual([]);
    store.setItem(
      LOCATES_KEY,
      JSON.stringify({
        v: 6,
        outcomes: [
          session({ share: null }, { inside: true, ageS: 60 }),
          session({ share: null, tries: [] }, { inside: true }),
          session({ share: null, tries: [] }, { inside: true, ageS: 60 }),
        ],
      }),
    );
    expect(keptLocates(store)).toHaveLength(1);
  });

  it('drops a walking session kept without the counts of its depth views and searches', () => {
    const store = memory();
    const session = (walking: object) => ({
      supported: true,
      depth: {},
      map: {},
      fix: { share: null, tries: [] },
      checks: {},
      taps: {},
      start: { inside: true, ageS: 60 },
      frame: {},
      walking,
    });
    const before = { status: 'tracking', firstMs: 13653, evaluations: 49, rooms: 4 };
    const counted = {
      ...before,
      views: 124,
      noDepth: 3,
      searches: 52,
      wide: 9,
      losses: 1,
      lostMs: 38_000,
      searchMs: { median: 151, p95: 2219 },
    };
    store.setItem(LOCATES_KEY, JSON.stringify({ v: 5, outcomes: [session(before)] }));
    expect(keptLocates(store)).toEqual([]);
    store.setItem(
      LOCATES_KEY,
      JSON.stringify({ v: 6, outcomes: [session(before), session(counted)] }),
    );
    expect(keptLocates(store)).toEqual([session(counted)]);
  });
});

describe('a session that did not end', () => {
  it('is reported once on the next load, with the depth it asked for', () => {
    const store = memory();
    markPending({ startedAt: '14:31:05', depth: 'raw' }, store);
    expect(takeLeftover(store)).toEqual({
      failed:
        'the session started at 14:31:05 (raw depth) did not end normally: the page was reloaded or the browser stopped it',
    });
    expect(store.items.has(PENDING_KEY)).toBe(false);
    expect(takeLeftover(store)).toBeUndefined();
  });

  it('leaves nothing when the session ended normally', () => {
    const store = memory();
    markPending({ startedAt: '14:31:05', depth: 'default' }, store);
    clearPending(store);
    expect(takeLeftover(store)).toBeUndefined();
  });
});
