import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { GRAPHICS_KEY, resolveGraphics } from '../graphics/settings';
import { defaultQuality, parseQuality, QUALITIES, QUALITY_LABEL, useQuality } from './setting';

const storedQuality = () =>
  (
    JSON.parse(window.localStorage.getItem(GRAPHICS_KEY) ?? 'null') as {
      value?: { quality?: string };
    } | null
  )?.value?.quality;
const storeQuality = (quality: string) =>
  window.localStorage.setItem(GRAPHICS_KEY, JSON.stringify({ v: 1, value: { quality } }));
const resolveQuality = (source: { search: string; stored: string | undefined; phone: boolean }) =>
  resolveGraphics({
    search: source.search,
    stored:
      source.stored === undefined ? undefined : { quality: parseQuality(source.stored) ?? 'fast' },
    phone: source.phone,
  }).quality;

afterEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('the quality setting', () => {
  it('defaults to auto on a phone and beautiful on a desktop', () => {
    expect(defaultQuality(true)).toBe('auto');
    expect(defaultQuality(false)).toBe('beautiful');
  });

  it('resolves the URL first, then the remembered value, then the device default', () => {
    expect(resolveQuality({ search: '?quality=fast', stored: 'auto', phone: false })).toBe('fast');
    expect(resolveQuality({ search: '', stored: 'auto', phone: false })).toBe('auto');
    expect(resolveQuality({ search: '?home=x', stored: undefined, phone: false })).toBe(
      'beautiful',
    );
    expect(resolveQuality({ search: '', stored: undefined, phone: true })).toBe('auto');
  });

  it('ignores values it does not know', () => {
    expect(parseQuality('ultra')).toBeUndefined();
    expect(resolveQuality({ search: '?quality=ultra', stored: 'fast', phone: true })).toBe('fast');
    expect(resolveQuality({ search: '?quality=ultra', stored: undefined, phone: true })).toBe(
      'auto',
    );
  });

  it('has one word per quality, on a phone and a desktop', () => {
    expect(QUALITIES.map((q) => QUALITY_LABEL[q])).toEqual(['Fast', 'Auto', 'Beautiful']);
  });
});

describe('useQuality', () => {
  it('the URL wins for the visit and is not remembered', () => {
    storeQuality('beautiful');
    window.history.replaceState(null, '', '/?quality=fast');
    const { result } = renderHook(() => useQuality(true));
    expect(result.current[0]).toBe('fast');
    expect(storedQuality()).toBe('beautiful');
  });

  it('a value chosen in the control is remembered and wins over the URL', () => {
    window.history.replaceState(null, '', '/?quality=fast');
    const { result, unmount } = renderHook(() => useQuality(true));
    act(() => result.current[1]('beautiful'));
    expect(result.current[0]).toBe('beautiful');
    expect(storedQuality()).toBe('beautiful');
    unmount();
    window.history.replaceState(null, '', '/');
    expect(renderHook(() => useQuality(true)).result.current[0]).toBe('beautiful');
  });

  it('falls back to the device default', () => {
    expect(renderHook(() => useQuality(true)).result.current[0]).toBe('auto');
    expect(renderHook(() => useQuality(false)).result.current[0]).toBe('beautiful');
  });
});
