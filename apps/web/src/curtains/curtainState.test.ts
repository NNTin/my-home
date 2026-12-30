import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { curtainKey, curtainOf, curtainStore, useCurtainTarget } from './curtainState';

const south = { id: 'window-south', values: { curtain: 'right', curtainClosed: 0 } };
const east = { id: 'window-east', values: { curtain: 'left', curtainClosed: 1 } };

afterEach(() => {
  curtainStore.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('curtainOf', () => {
  it('is a window use that hangs a curtain, with its seed value', () => {
    expect(curtainOf(south)).toEqual({ id: 'window-south', closed: 0 });
    expect(curtainOf({ id: 'w', values: { curtain: 'both', curtainClosed: 0.4 } })?.closed).toBe(
      0.4,
    );
  });

  it('is nothing for a window without a curtain, or nothing selected', () => {
    expect(curtainOf({ id: 'w', values: { curtain: 'none', curtainClosed: 1 } })).toBeUndefined();
    expect(curtainOf({ id: 'door', values: {} })).toBeUndefined();
    expect(curtainOf(undefined)).toBeUndefined();
  });

  it('clamps the seed value to 0..1', () => {
    expect(curtainOf({ id: 'w', values: { curtain: 'left', curtainClosed: 3 } })?.closed).toBe(1);
    expect(curtainOf({ id: 'w', values: { curtain: 'left', curtainClosed: -1 } })?.closed).toBe(0);
    expect(curtainOf({ id: 'w', values: { curtain: 'left', curtainClosed: 'x' } })?.closed).toBe(0);
  });
});

describe('curtainStore', () => {
  const a = curtainOf(south);
  const b = curtainOf(east);
  if (!a || !b) throw new Error('both windows hang a curtain');

  it('starts from the overrides', () => {
    expect(curtainStore.of(a)).toBe(0);
    expect(curtainStore.of(b)).toBe(1);
  });

  it('keeps one value per use, and clamps it', () => {
    curtainStore.set(a, 0.6);
    expect(curtainStore.of(a)).toBe(0.6);
    expect(curtainStore.of(b)).toBe(1);
    curtainStore.set(b, -2);
    expect(curtainStore.of(b)).toBe(0);
    curtainStore.set(a, 7);
    expect(curtainStore.of(a)).toBe(1);
  });

  it('toggles open and closed from the nearer end', () => {
    expect(curtainStore.toggle(a)).toBe(1);
    expect(curtainStore.toggle(a)).toBe(0);
    curtainStore.set(a, 0.7);
    expect(curtainStore.toggle(a)).toBe(0);
  });

  it('tells its listeners once per change', () => {
    const heard = vi.fn();
    const stop = curtainStore.subscribe(heard);
    curtainStore.set(a, 0.5);
    curtainStore.set(a, 0.5);
    curtainStore.set(a, 0.5, 'follow');
    stop();
    curtainStore.set(a, 0.2);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('writes nothing: no request and no stored setting', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const stored = vi.spyOn(Storage.prototype, 'setItem');
    curtainStore.set(a, 0.3, 'follow');
    curtainStore.toggle(b);
    curtainKey('curtain', { curtain: a });
    expect(fetch).not.toHaveBeenCalled();
    expect(stored).not.toHaveBeenCalled();
  });
});

describe('useCurtainTarget', () => {
  it('follows the store, and is the seed while nothing was set', () => {
    const a = curtainOf(south);
    const { result } = renderHook(() => useCurtainTarget(a));
    expect(result.current).toEqual({ closed: 0, motion: 'spring' });
    act(() => void curtainStore.set({ id: 'window-south', closed: 0 }, 0.8, 'follow'));
    expect(result.current).toEqual({ closed: 0.8, motion: 'follow' });
  });

  it('is nothing without a curtain', () => {
    const { result } = renderHook(() => useCurtainTarget(undefined));
    expect(result.current).toBeUndefined();
  });
});

describe('curtainKey', () => {
  it('toggles the selected curtain and says it did', () => {
    const a = curtainOf(south);
    expect(curtainKey('curtain', { curtain: a })).toBe(true);
    expect(a && curtainStore.of(a)).toBe(1);
  });

  it('does nothing for another action or without a curtain', () => {
    expect(curtainKey('walk', { curtain: curtainOf(south) })).toBe(false);
    expect(curtainKey('curtain', {})).toBe(false);
    expect(curtainKey('curtain', undefined)).toBe(false);
  });
});
