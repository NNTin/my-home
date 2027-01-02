import { act, fireEvent, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { buildHome } from '../builder/buildHome';
import { publishedStates } from '../published/states';
import { mockHome } from '../test/fixtures';
import { fakeTime, pass } from '../test/time';
import type { Figure } from './figure';
import { TRACK_INTERVAL_MS } from './figureFeed';
import { useWalk } from './useWalk';
import { buildWalkWorld } from './world';

fakeTime();

const world = buildWalkWorld(mockHome, buildHome(mockHome));
const start: Figure = { x: 0.5, z: 0, y: -1.2, levelId: 'souterrain', yaw: 0, pitch: 0 };
const FRAME_MS = 16;
const frames = (count: number) => act(() => pass(count * FRAME_MS));

describe('the walk publishes its figure', () => {
  it('moving while a key walks it, still once it stopped and the page shows where', async () => {
    const { result, unmount } = renderHook(() => useWalk(world, start, true));
    await frames(3);
    expect(publishedStates().figure).toBe('still');
    fireEvent.keyDown(window, { key: 'w' });
    await frames(10);
    expect(publishedStates().figure).toBe('moving');
    fireEvent.keyUp(window, { key: 'w' });
    await frames(20);
    expect(publishedStates().figure).toBe('still');
    expect(result.current.published()).toBe(result.current.figureRef.current);
    unmount();
    expect(publishedStates().figure).toBeUndefined();
  });

  it('moving after a placement until the page shows the placed figure', async () => {
    const { result, unmount } = renderHook(() => useWalk(world, start, true));
    await frames(3);
    const placed = { ...start, x: 1.5 };
    const seen: [string | undefined, boolean][] = [];
    const watch = new MutationObserver(() =>
      seen.push([publishedStates().figure, result.current.published() === placed]),
    );
    watch.observe(document.documentElement, { attributeFilter: ['data-app-figure'] });
    act(() => result.current.place(placed));
    await frames(20);
    watch.disconnect();
    expect(seen).toEqual([
      ['moving', false],
      ['still', true],
    ]);
    unmount();
  });

  it('a tracked pose at once, without a frame of its own, at most every 250 ms', async () => {
    const { result, unmount } = renderHook(() => useWalk(world, start, false));
    const heard: Figure[] = [];
    result.current.subscribe(() => heard.push(result.current.published()));
    const first = { ...start, x: 1.5, levelId: 'ground' };
    const second = { ...start, x: 2 };
    const third = { ...start, x: 2.5 };
    act(() => result.current.track(first));
    act(() => result.current.track(second));
    expect(heard).toEqual([first]);
    expect(result.current.levelId).toBe('ground');
    expect(result.current.figureRef.current).toBe(second);
    await act(() => pass(TRACK_INTERVAL_MS));
    act(() => result.current.track(third));
    expect(heard).toEqual([first, third]);
    expect(result.current.levelId).toBe('souterrain');
    unmount();
  });

  it('while AR poses come each frame, tells the HUD only through them, and the last one once they stop', async () => {
    const { result, unmount } = renderHook(() => useWalk(world, start, true));
    await frames(3);
    const heard: Figure[] = [];
    result.current.subscribe(() => heard.push(result.current.published()));
    let last = start;
    for (let i = 0; i < 60; i += 1) {
      last = { ...start, x: 0.5 + i * 0.01 };
      act(() => result.current.track(last));
      await frames(1);
    }
    expect(heard).toHaveLength(4);
    await frames(20);
    expect(heard).toHaveLength(5);
    expect(result.current.published().x).toBeCloseTo(last.x);
    unmount();
  });
});
