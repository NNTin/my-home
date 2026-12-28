import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { SceneTime } from './sceneTime';
import { useHeldSceneTime, useSceneTimeAt } from './useSceneTime';

const at = (minute: number): SceneTime => ({ day: Date.UTC(2026, 5, 15), minute, offset: 120 });

describe('the scene time a render holds', () => {
  it('keeps the live time it opened with while the live clock ticks', () => {
    const opened = at(780);
    const { result, rerender } = renderHook(
      ({ time, simulated, on }) => useHeldSceneTime(time, simulated, on),
      { initialProps: { time: at(779), simulated: false, on: false } },
    );
    rerender({ time: opened, simulated: false, on: true });
    expect(result.current).toBe(opened);
    rerender({ time: at(781), simulated: false, on: true });
    rerender({ time: at(782), simulated: false, on: true });
    expect(result.current).toBe(opened);
  });

  it('follows a scrub, the return to live, and a new opening', () => {
    const { result, rerender } = renderHook(
      ({ time, simulated, on }) => useHeldSceneTime(time, simulated, on),
      { initialProps: { time: at(780), simulated: false, on: true } },
    );
    const scrubbed = at(1330);
    rerender({ time: scrubbed, simulated: true, on: true });
    expect(result.current).toBe(scrubbed);
    const later = at(1331);
    rerender({ time: later, simulated: true, on: true });
    expect(result.current).toBe(later);
    const live = at(781);
    rerender({ time: live, simulated: false, on: true });
    expect(result.current).toBe(live);
    rerender({ time: at(790), simulated: false, on: false });
    const reopened = at(800);
    rerender({ time: reopened, simulated: false, on: true });
    expect(result.current).toBe(reopened);
  });
});

describe('the scene time with a fixed sun', () => {
  it('stands at the chosen minute, as a simulated time, and a scrub still moves it', () => {
    const { result } = renderHook(() => useSceneTimeAt(600));
    expect(result.current.time.minute).toBe(600);
    expect(result.current.simulated).toBe(true);
    act(() => result.current.setMinute(900));
    expect(result.current.time.minute).toBe(900);
    act(() => result.current.reset());
    expect(result.current.time.minute).toBe(600);
  });

  it('follows the live clock without one', () => {
    expect(renderHook(() => useSceneTimeAt(undefined)).result.current.simulated).toBe(false);
  });
});
