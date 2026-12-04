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
    store.setItem(LOCATES_KEY, '{"v":1,"outcomes":[{"supported":true},{"failed":"x"}]}');
    expect(keptLocates(store)).toEqual([{ failed: 'x' }]);
    store.setItem(LOCATES_KEY, 'not json');
    expect(keptLocates(store)).toEqual([]);
    store.setItem(LOCATES_KEY, '{"v":2,"outcomes":[]}');
    expect(keptLocates(store)).toEqual([]);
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
