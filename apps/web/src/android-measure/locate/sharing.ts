import { createScope, type Scope } from '../../scope/scope';
import type { Floor } from './live-pose';

export interface SharedSession {
  homeId: string;
  floor: Floor;
  signal: AbortSignal;
}

let current: { session: SharedSession; scope: Scope } | null = null;

export const sharedSession = (): SharedSession | null => current?.session ?? null;

export function shareSession(next: Omit<SharedSession, 'signal'> | null): void {
  current?.scope.end();
  if (!next) {
    current = null;
    return;
  }
  const scope = createScope();
  current = { session: { ...next, signal: scope.signal }, scope };
}
