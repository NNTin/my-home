import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SceneTime } from './sceneTime';
import { setLapse, stopLapse, type LapseRate } from './timeLapse';
import { useHeldSceneTime, useSceneTime, useSceneTimeAt } from './useSceneTime';

const MID_MINUTE = new Date('2026-06-15T10:00:30Z');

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

describe('a time lapse of the sun', () => {
  afterEach(() => vi.useRealTimers());

  it('moves the scene one minute at a time at its rate, one render a scene minute', () => {
    vi.useFakeTimers({ now: MID_MINUTE });
    let renders = 0;
    const { result } = renderHook(
      ({ lapse }: { lapse: LapseRate | undefined }) => {
        renders += 1;
        return useSceneTimeAt(720, lapse);
      },
      { initialProps: { lapse: 360 } },
    );
    const before = renders;
    for (let step = 0; step < 6; step++)
      act(() => {
        vi.advanceTimersToNextTimer();
      });
    expect(result.current.time.minute).toBe(726);
    expect(result.current.simulated).toBe(true);
    expect(renders - before).toBe(6);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.time.minute).toBe(732);
  });

  it('runs past midnight at 60x, keeps its time when its speed changes, and stops back at the fixed time', () => {
    vi.useFakeTimers({ now: MID_MINUTE });
    const { result, rerender } = renderHook(
      ({ lapse }: { lapse: LapseRate | undefined }) => useSceneTimeAt(1439, lapse),
      { initialProps: { lapse: 60 as LapseRate | undefined } },
    );
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(result.current.time.minute).toBe(1);
    rerender({ lapse: 360 });
    expect(result.current.time.minute).toBe(1);
    rerender({ lapse: undefined });
    expect(result.current.time.minute).toBe(1439);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current.time.minute).toBe(1439);
  });

  it('stops back at real time without a fixed sun', () => {
    vi.useFakeTimers({ now: MID_MINUTE });
    const { result, rerender } = renderHook(
      ({ lapse }: { lapse: LapseRate | undefined }) => useSceneTimeAt(undefined, lapse),
      { initialProps: { lapse: 1440 as LapseRate | undefined } },
    );
    const live = result.current.time.minute;
    act(() => {
      vi.advanceTimersByTime(260);
    });
    expect(result.current.simulated).toBe(true);
    rerender({ lapse: undefined });
    expect(result.current.simulated).toBe(false);
    expect(result.current.time.minute).toBe(live);
  });

  it('is started and stopped from the store, and not stored', () => {
    vi.useFakeTimers({ now: MID_MINUTE });
    const { result } = renderHook(() => useSceneTime());
    const start = result.current.time.minute;
    act(() => setLapse(1440));
    act(() => {
      vi.advanceTimersByTime(260);
    });
    const ran = result.current.time.minute;
    expect((ran - start + 1440) % 1440).toBe(6);
    act(() => stopLapse());
    expect(result.current.simulated).toBe(false);
    expect(localStorage.getItem('my-home.graphics') ?? '').not.toContain('lapse');
  });
});
