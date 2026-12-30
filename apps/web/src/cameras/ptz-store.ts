import { clampPtz, type CameraCapability, type PtzState } from '@my-home/shared';
import { useCallback, useSyncExternalStore } from 'react';

export interface PlacedCamera {
  capability: CameraCapability;
  home: PtzState;
}

type Listener = () => void;

function createPtzStore() {
  const states = new Map<string, PtzState>();
  const homes = new WeakMap<PlacedCamera, PtzState>();
  const listeners = new Set<Listener>();
  const homeOf = (camera: PlacedCamera) => {
    let home = homes.get(camera);
    if (!home) {
      home = clampPtz(camera.home, camera.capability);
      homes.set(camera, home);
    }
    return home;
  };
  const changed = () => listeners.forEach((listener) => listener());
  return {
    of(id: string, camera: PlacedCamera): PtzState {
      return states.get(id) ?? homeOf(camera);
    },
    set(id: string, state: PtzState, camera: PlacedCamera): PtzState {
      const clamped = clampPtz(state, camera.capability);
      const now = states.get(id);
      if (now?.pan === clamped.pan && now.tilt === clamped.tilt && now.zoom === clamped.zoom)
        return now;
      states.set(id, clamped);
      changed();
      return clamped;
    },
    home(id: string): void {
      if (states.delete(id)) changed();
    },
    clear(): void {
      if (!states.size) return;
      states.clear();
      changed();
    },
    subscribe(listener: Listener): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export type PtzStore = ReturnType<typeof createPtzStore>;

export const ptzStore: PtzStore = createPtzStore();

export function usePtz(id: string, camera: PlacedCamera | undefined): PtzState | undefined {
  const read = useCallback(() => (camera ? ptzStore.of(id, camera) : undefined), [id, camera]);
  return useSyncExternalStore(ptzStore.subscribe, read);
}
