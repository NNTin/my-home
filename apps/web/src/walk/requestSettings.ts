import { StoredWalkRequests, WALK_REQUESTS_VERSION } from '@my-home/shared';
import { useState } from 'react';
import { readStored, storedValue, writeStored } from '../storage/stored';

export const WALK_REQUESTS_KEY = 'my-home.walk.requests';

export const readRequestsShown = (): boolean =>
  storedValue(readStored(WALK_REQUESTS_KEY, StoredWalkRequests))?.value ?? true;

export const writeRequestsShown = (value: boolean) =>
  writeStored(WALK_REQUESTS_KEY, StoredWalkRequests, { v: WALK_REQUESTS_VERSION, value });

export interface RequestSwitch {
  shown: boolean;
  show(shown: boolean): void;
}

export function useRequestSwitch(): RequestSwitch {
  const [shown, setShown] = useState(readRequestsShown);
  const show = (next: boolean) => {
    writeRequestsShown(next);
    setShown(next);
  };
  return { shown, show };
}
