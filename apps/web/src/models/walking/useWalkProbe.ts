import { useEffect } from 'react';
import { actorStore } from '../../actors/store';

export interface WalkDriver {
  short(): string | undefined;
}

declare global {
  interface Window {
    __myHomeWalk?: WalkDriver;
  }
}

export function useWalkProbe(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    window.__myHomeWalk = {
      short() {
        const free = actorStore
          .shown()
          .find(({ id, moving }) => !moving && !actorStore.seen().has(id));
        if (!free) return undefined;
        actorStore.ask(free.id, { kind: 'trip', short: true });
        return free.id;
      },
    };
    return () => {
      delete window.__myHomeWalk;
    };
  }, [on]);
}
