import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { lookStore } from '../cameras/look';
import { eyeOf, shownSelection, useLookId } from './lookThrough';

afterEach(() => act(() => lookStore.leave()));

describe('the look of the viewer', () => {
  it('follows the store, is left when the walk starts and when the viewer closes', () => {
    const { result, rerender, unmount } = renderHook(({ walking }) => useLookId(walking), {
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

  it('hides the selection and the photo while it looks', () => {
    expect(shownSelection(undefined, 'a')).toBe('a');
    expect(shownSelection('cam', 'a')).toBeUndefined();
    expect(eyeOf(undefined, 'cam')).toBe('cam');
    expect(eyeOf(undefined, undefined)).toBeUndefined();
  });
});
