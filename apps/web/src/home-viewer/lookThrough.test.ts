import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lookStore } from '../cameras/look';
import { EMEET_PIXY_CAMERA } from '@my-home/shared';
import type { FurnitureView } from '../scene/FurnitureLayer';
import { eyeOf, shownSelection, useLook, useLookId } from './lookThrough';

afterEach(() => act(() => lookStore.leave()));

describe('the look of the viewer', () => {
  it('follows the store, is left when the walk starts and when the viewer closes', () => {
    const photo = { viewing: false, view: vi.fn() };
    const { result, rerender, unmount } = renderHook(({ walking }) => useLookId(walking, photo), {
      initialProps: { walking: false },
    });
    expect(result.current).toBeUndefined();
    act(() => lookStore.through('souterrain-emeet-pixy-1'));
    expect(result.current).toBe('souterrain-emeet-pixy-1');
    rerender({ walking: true });
    expect([result.current, lookStore.looking()]).toEqual([undefined, undefined]);
    rerender({ walking: false });
    act(() => lookStore.through('souterrain-emeet-pixy-2'));
    unmount();
    expect(lookStore.looking()).toBeUndefined();
  });

  it('is one eye at a time: a photo view leaves the look, and a look ends the photo view', () => {
    const view = vi.fn();
    const { rerender } = renderHook(({ viewing }) => useLookId(false, { viewing, view }), {
      initialProps: { viewing: false },
    });
    act(() => lookStore.through('souterrain-emeet-pixy-1'));
    expect(view).toHaveBeenCalledWith(false);
    rerender({ viewing: true });
    expect(lookStore.looking()).toBeUndefined();
    view.mockClear();
    act(() => lookStore.through('souterrain-emeet-pixy-1'));
    expect(view).toHaveBeenCalledWith(false);
    rerender({ viewing: false });
    expect(lookStore.looking()).toBe('souterrain-emeet-pixy-1');
  });

  it('is left when the camera is no longer among the furniture, deleted or undone', () => {
    const ID = 'souterrain-emeet-pixy-1';
    const placed: FurnitureView = {
      id: ID,
      position: [1, 0.9, -2],
      rotationY: 0,
      size: { width: 0.05, depth: 0.05, height: 0.1 },
      parts: [],
      camera: { capability: EMEET_PIXY_CAMERA, home: { pan: 0, tilt: 0, zoom: 1 } },
      selected: false,
      colliding: false,
    };
    act(() => lookStore.through(ID));
    const { result, rerender } = renderHook(({ views }) => useLook(views, lookStore.looking()), {
      initialProps: { views: [placed] },
    });
    expect(result.current?.selected.id).toBe(ID);
    expect(lookStore.looking()).toBe(ID);
    rerender({ views: [] });
    expect(result.current).toBeUndefined();
    expect(lookStore.looking()).toBeUndefined();
  });

  it('hides the selection and the photo while it looks', () => {
    expect(shownSelection(undefined, 'a')).toBe('a');
    expect(shownSelection('cam', 'a')).toBeUndefined();
    expect(eyeOf(undefined, 'cam')).toBe('cam');
    expect(eyeOf(undefined, undefined)).toBeUndefined();
  });
});
