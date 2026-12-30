import { EMEET_PIXY_CAMERA } from '@my-home/shared';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ptzStore, usePtz, type PlacedCamera } from './ptz-store';

const camera: PlacedCamera = {
  capability: EMEET_PIXY_CAMERA,
  home: { pan: -30, tilt: 10, zoom: 1.2 },
};

afterEach(() => ptzStore.clear());

describe('the PTZ store', () => {
  it('starts each camera at its home position, by its use id', () => {
    expect(ptzStore.of('souterrain-emeet-pixy-1', camera)).toEqual(camera.home);
    expect(ptzStore.of('souterrain-emeet-pixy-1', camera)).toBe(
      ptzStore.of('souterrain-emeet-pixy-1', camera),
    );
    const beyond = { ...camera, home: { pan: 200, tilt: 0, zoom: 1 } };
    expect(ptzStore.of('souterrain-emeet-pixy-2', beyond)).toEqual({ pan: 150, tilt: 0, zoom: 1 });
  });

  it('sets a state within the limits, tells its listeners once, and goes home again', () => {
    const listener = vi.fn();
    const stop = ptzStore.subscribe(listener);
    expect(ptzStore.set('a', { pan: 400, tilt: -100, zoom: 2 }, camera)).toEqual({
      pan: 150,
      tilt: -80,
      zoom: 1.5,
    });
    expect(ptzStore.of('a', camera)).toEqual({ pan: 150, tilt: -80, zoom: 1.5 });
    expect(ptzStore.of('b', camera)).toEqual(camera.home);
    ptzStore.set('a', { pan: 150, tilt: -80, zoom: 1.5 }, camera);
    expect(listener).toHaveBeenCalledTimes(1);
    ptzStore.home('a');
    expect(ptzStore.of('a', camera)).toEqual(camera.home);
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    ptzStore.set('a', { pan: 1, tilt: 1, zoom: 1 }, camera);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('gives a component the state of its camera as it changes, and none to a piece without one', () => {
    const { result } = renderHook(() => usePtz('a', camera));
    expect(result.current).toEqual(camera.home);
    act(() => void ptzStore.set('a', { pan: 45, tilt: 0, zoom: 1 }, camera));
    expect(result.current).toEqual({ pan: 45, tilt: 0, zoom: 1 });
    expect(renderHook(() => usePtz('a', undefined)).result.current).toBeUndefined();
  });
});
