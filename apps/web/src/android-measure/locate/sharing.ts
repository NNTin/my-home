import type { Floor } from './live-pose';

export interface SharedSession {
  homeId: string;
  floor: Floor;
}

let current: SharedSession | null = null;

export const sharedSession = (): SharedSession | null => current;

export function shareSession(session: SharedSession | null): void {
  current = session;
}
