import {
  LOCATE_START_VERSION,
  StoredLocateStart,
  StoredWalkSession,
  WALK_SESSION_VERSION,
  type PhotoSensors,
} from '@my-home/shared';
import { readStored, removeStored, storedValue, writeStored } from '../storage/stored';
import type { Figure } from './figure';
import type { CameraMode } from './useCompass';

export interface WalkSession {
  homeId: string;
  view: 'first' | 'third';
  figure: Figure;
  mode: CameraMode;
  pending?: { figure: Figure; sensors: PhotoSensors; at: number };
  draft?: { note: string; tags: string[] };
  savedAt: number;
}

export { LOCATE_START_VERSION, WALK_SESSION_VERSION };

export const WALK_SESSION_KEY = 'my-home.walk.session';
export const WALK_SESSION_MAX_AGE_MS = 2 * 60 * 60 * 1000;

const fresh = (savedAt: number, now: number) => now - savedAt <= WALK_SESSION_MAX_AGE_MS;

export function loadWalkSession(homeId: string, now = Date.now()): WalkSession | undefined {
  const session = storedValue(readStored(WALK_SESSION_KEY, StoredWalkSession, 'session'))?.value;
  if (!session || session.homeId !== homeId || !fresh(session.savedAt, now)) return undefined;
  return session;
}

export function saveWalkSession(session: Omit<WalkSession, 'savedAt'> | undefined): void {
  if (!session) removeStored(WALK_SESSION_KEY, 'session');
  else
    writeStored(
      WALK_SESSION_KEY,
      StoredWalkSession,
      { v: WALK_SESSION_VERSION, value: { ...session, savedAt: Date.now() } },
      'session',
    );
}

export const LOCATE_START_KEY = 'my-home.locate.start';

export interface LocateStart {
  homeId: string;
  figure: Figure;
  place?: string;
  savedAt: number;
}

export function saveLocateStart(homeId: string, figure: Figure, place?: string): void {
  writeStored(
    LOCATE_START_KEY,
    StoredLocateStart,
    {
      v: LOCATE_START_VERSION,
      value: { homeId, figure, ...(place && { place }), savedAt: Date.now() },
    },
    'session',
  );
}

export function loadLocateStart(now = Date.now()): LocateStart | undefined {
  const start = storedValue(readStored(LOCATE_START_KEY, StoredLocateStart, 'session'))?.value;
  return start && fresh(start.savedAt, now) ? start : undefined;
}

export function clearLocateStart(): void {
  removeStored(LOCATE_START_KEY, 'session');
}

export function locateStartLabel(start: LocateStart | undefined, now = Date.now()): string {
  if (!start) return 'Walk start: none. Walk the figure in the viewer first.';
  const where = start.place ?? (start.figure.levelId ? 'inside' : 'outside');
  return `Walk start: ${where}, ${Math.round((now - start.savedAt) / 60_000)} min old`;
}
