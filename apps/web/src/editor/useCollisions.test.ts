import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { furniture } from '../catalog/furniture';
import { forgetSceneSteps, sceneSteps } from '../loading/sceneSteps';
import { editorItem, mockHome } from '../test/fixtures';
import { createContext } from './operations';
import { useCollisions } from './useCollisions';

const ctx = createContext(mockHome, furniture);
const apart = [editorItem(), editorItem({ id: 'item-2', position: { x: 3, z: 2.5 } })];
const stacked = [editorItem(), editorItem({ id: 'item-2' })];
const checks = () => sceneSteps().collisions?.runs ?? 0;

function idleByHand() {
  const waiting: (() => void)[] = [];
  vi.stubGlobal('requestIdleCallback', (run: () => void) => waiting.push(run));
  vi.stubGlobal('cancelIdleCallback', () => undefined);
  return () => act(() => waiting.splice(0).forEach((run) => run()));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetSceneSteps();
});

describe('the collision flags', () => {
  it('are not taken while the page loads, and are taken once it is idle', () => {
    const idle = idleByHand();
    const { result } = renderHook(() => useCollisions(ctx, stacked, false));
    expect(result.current.size).toBe(0);
    expect(checks()).toBe(0);
    idle();
    expect([...result.current.keys()].sort()).toEqual(['item-1', 'item-2']);
    expect(checks()).toBe(1);
  });

  it('are taken at once in edit mode', () => {
    idleByHand();
    const { result } = renderHook(() => useCollisions(ctx, stacked, true));
    expect(result.current.size).toBe(2);
  });

  it('follow the items once taken', () => {
    const idle = idleByHand();
    const { result, rerender } = renderHook(({ items }) => useCollisions(ctx, items, false), {
      initialProps: { items: apart },
    });
    idle();
    expect(result.current.size).toBe(0);
    rerender({ items: stacked });
    expect(result.current.size).toBe(2);
  });

  it('stay the same empty map while nothing collides, so the furniture is not drawn again', () => {
    const idle = idleByHand();
    const { result, rerender } = renderHook(({ items }) => useCollisions(ctx, items, false), {
      initialProps: { items: apart },
    });
    const before = result.current;
    idle();
    expect(checks()).toBe(1);
    expect(result.current).toBe(before);
    rerender({ items: [...apart] });
    expect(checks()).toBe(2);
    expect(result.current).toBe(before);
  });
});
