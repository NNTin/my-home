import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CEILING_LIGHTS_KEY, useCeilingLights } from './ceilingLights';

afterEach(() => window.localStorage.clear());

describe('useCeilingLights', () => {
  it('is off by default', () => {
    expect(renderHook(() => useCeilingLights()).result.current[0]).toBe(false);
  });

  it('is remembered on this device', () => {
    const first = renderHook(() => useCeilingLights());
    act(() => first.result.current[1](true));
    expect(first.result.current[0]).toBe(true);
    expect(window.localStorage.getItem(CEILING_LIGHTS_KEY)).toBe('on');
    expect(renderHook(() => useCeilingLights()).result.current[0]).toBe(true);
    act(() => first.result.current[1](false));
    expect(renderHook(() => useCeilingLights()).result.current[0]).toBe(false);
  });
});
