import { useSyncExternalStore } from 'react';

const NONE: ReadonlySet<string> = new Set();
const modelled = new WeakMap<object, ReadonlySet<string>>();
const listeners = new Set<() => void>();

export const modelledPieces = {
  set(scene: object, ids: ReadonlySet<string>) {
    modelled.set(scene, ids.size ? ids : NONE);
    for (const listener of [...listeners]) listener();
  },
  of: (scene: object): ReadonlySet<string> => modelled.get(scene) ?? NONE,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

export const useModelledPieces = (scene: object): ReadonlySet<string> =>
  useSyncExternalStore(modelledPieces.subscribe, () => modelledPieces.of(scene));
