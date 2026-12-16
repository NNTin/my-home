import { useSyncExternalStore } from 'react';

const NONE: ReadonlySet<string> = new Set();
const replaced = new WeakMap<object, ReadonlySet<string>>();
const listeners = new Set<() => void>();

export const replacedPieces = {
  set(scene: object, ids: ReadonlySet<string>) {
    replaced.set(scene, ids.size ? ids : NONE);
    for (const listener of [...listeners]) listener();
  },
  of: (scene: object): ReadonlySet<string> => replaced.get(scene) ?? NONE,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

export const useReplacedPieces = (scene: object): ReadonlySet<string> =>
  useSyncExternalStore(replacedPieces.subscribe, () => replacedPieces.of(scene));
