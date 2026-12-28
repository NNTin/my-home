import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setLapse, stopLapse } from '../lighting/timeLapse';
import { useFrameGovernor } from './SceneCanvas';

describe('the frame governor during a time lapse', () => {
  it('draws fast frames while the lapse runs, and refines once it stops', () => {
    const { result } = renderHook(() => useFrameGovernor('auto', false));
    expect(result.current.moving).toBe(false);
    act(() => setLapse(360));
    expect(result.current.moving).toBe(true);
    expect(result.current.tier()).toBe('fast');
    act(() => setLapse(60));
    expect(result.current.moving).toBe(true);
    act(() => stopLapse());
    expect(result.current.moving).toBe(false);
  });
});
