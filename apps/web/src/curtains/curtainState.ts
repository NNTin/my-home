import type { ParamValues } from '@my-home/shared';
import { useCallback, useSyncExternalStore } from 'react';

export interface CurtainOf {
  id: string;
  closed: number;
}

export type CurtainMotion = 'follow' | 'spring';

export interface CurtainTarget {
  closed: number;
  motion: CurtainMotion;
}

type Listener = () => void;

const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

export function curtainOf(
  use: { id: string; values: ParamValues } | undefined,
): CurtainOf | undefined {
  if (!use) return undefined;
  const { curtain } = use.values;
  if (curtain === undefined || curtain === 'none') return undefined;
  return { id: use.id, closed: clamp01(Number(use.values.curtainClosed)) };
}

function createCurtainStore() {
  const targets = new Map<string, CurtainTarget>();
  const seeds = new Map<string, CurtainTarget>();
  const seedOf = ({ id, closed }: CurtainOf) => {
    const key = `${id}\n${closed}`;
    let seed = seeds.get(key);
    if (!seed) seeds.set(key, (seed = { closed: clamp01(closed), motion: 'spring' }));
    return seed;
  };
  const listeners = new Set<Listener>();
  const changed = () => listeners.forEach((listener) => listener());
  const store = {
    target(curtain: CurtainOf): CurtainTarget {
      return targets.get(curtain.id) ?? seedOf(curtain);
    },
    of(curtain: CurtainOf): number {
      return store.target(curtain).closed;
    },
    set(curtain: CurtainOf, closed: number, motion: CurtainMotion = 'spring'): number {
      const next = { closed: clamp01(closed), motion };
      const now = targets.get(curtain.id);
      if (now?.closed === next.closed && now.motion === motion) return next.closed;
      targets.set(curtain.id, next);
      changed();
      return next.closed;
    },
    toggle(curtain: CurtainOf): number {
      return store.set(curtain, store.of(curtain) >= 0.5 ? 0 : 1);
    },
    clear(): void {
      if (!targets.size) return;
      targets.clear();
      changed();
    },
    subscribe(listener: Listener): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return store;
}

export type CurtainStore = ReturnType<typeof createCurtainStore>;

export const curtainStore: CurtainStore = createCurtainStore();

export function useCurtainTarget(curtain: CurtainOf | undefined): CurtainTarget | undefined {
  const id = curtain?.id;
  const seed = curtain?.closed ?? 0;
  const read = useCallback(
    () => (id === undefined ? undefined : curtainStore.target({ id, closed: seed })),
    [id, seed],
  );
  return useSyncExternalStore(curtainStore.subscribe, read);
}

export function curtainKey(id: string, piece: { curtain?: CurtainOf | undefined } | undefined) {
  if (id !== 'curtain' || !piece?.curtain) return false;
  curtainStore.toggle(piece.curtain);
  return true;
}
