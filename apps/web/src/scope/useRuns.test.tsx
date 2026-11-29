import { StrictMode } from 'react';
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Runs } from './scope';
import { useRuns } from './useRuns';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useRuns', () => {
  it('keeps the same runs over renders, and ends the current one on unmount', () => {
    const { result, rerender, unmount } = renderHook(() => useRuns());
    const runs: Runs = result.current;
    const fired = vi.fn();
    rerender();
    expect(result.current).toBe(runs);
    runs.start().after(10, fired);
    unmount();
    vi.advanceTimersByTime(10);
    expect(fired).not.toHaveBeenCalled();
    expect(runs.current.ended).toBe(true);
  });

  it('has a live run after strict mode mounted it twice', () => {
    const { result } = renderHook(() => useRuns(), { wrapper: StrictMode });
    expect(result.current.current.ended).toBe(false);
  });
});
