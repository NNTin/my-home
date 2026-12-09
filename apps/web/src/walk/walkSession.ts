import type { PhotoSensors } from '@my-home/shared';
import type { Figure } from './figure';
import type { CameraMode } from './useCompass';
import { storedIfPossible } from '../storage/storedIfPossible';

export interface WalkSession {
  homeId: string;
  view: 'first' | 'third';
  figure: Figure;
  mode: CameraMode;
  pending?: { figure: Figure; sensors: PhotoSensors; at: number };
  draft?: { note: string; tags: string[] };
  savedAt: number;
}

export const WALK_SESSION_KEY = 'my-home.walk.session';
export const WALK_SESSION_MAX_AGE_MS = 2 * 60 * 60 * 1000;

const storage = (): Storage | undefined => {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
};

const isFigure = (value: unknown): value is Figure => {
  const f = value as Partial<Figure> | null;
  return (
    typeof f === 'object' &&
    f !== null &&
    [f.x, f.y, f.z, f.yaw, f.pitch].every((n) => typeof n === 'number' && Number.isFinite(n)) &&
    (f.levelId === undefined || typeof f.levelId === 'string')
  );
};

export function loadWalkSession(homeId: string, now = Date.now()): WalkSession | undefined {
  let value: Partial<WalkSession> & { heading?: unknown; tilt?: unknown };
  try {
    value = JSON.parse(storage()?.getItem(WALK_SESSION_KEY) ?? 'null') as typeof value;
  } catch {
    return undefined;
  }
  if (
    !value ||
    value.homeId !== homeId ||
    (value.view !== 'first' && value.view !== 'third') ||
    !isFigure(value.figure) ||
    typeof value.savedAt !== 'number' ||
    now - value.savedAt > WALK_SESSION_MAX_AGE_MS
  ) {
    return undefined;
  }
  const pending =
    value.pending && isFigure(value.pending.figure) && typeof value.pending.at === 'number'
      ? value.pending
      : undefined;
  const draft =
    value.draft &&
    typeof value.draft.note === 'string' &&
    Array.isArray(value.draft.tags) &&
    value.draft.tags.every((t) => typeof t === 'string')
      ? value.draft
      : undefined;
  return {
    homeId,
    view: value.view,
    figure: value.figure,
    mode:
      value.mode === 'sensors' || value.mode === 'manual'
        ? value.mode
        : value.heading === true || value.tilt === true
          ? 'sensors'
          : 'manual',
    ...(pending && { pending }),
    ...(draft && { draft }),
    savedAt: value.savedAt,
  };
}

export function saveWalkSession(session: Omit<WalkSession, 'savedAt'> | undefined): void {
  storedIfPossible(() => {
    if (!session) storage()?.removeItem(WALK_SESSION_KEY);
    else {
      const savedAt = Date.now();
      storage()?.setItem(WALK_SESSION_KEY, JSON.stringify({ ...session, savedAt }));
    }
  });
}

export const LOCATE_START_KEY = 'my-home.locate.start';

export interface LocateStart {
  homeId: string;
  figure: Figure;
  place?: string;
  savedAt: number;
}

export function saveLocateStart(homeId: string, figure: Figure, place?: string): void {
  storedIfPossible(() =>
    storage()?.setItem(
      LOCATE_START_KEY,
      JSON.stringify({ homeId, figure, ...(place && { place }), savedAt: Date.now() }),
    ),
  );
}

export function loadLocateStart(now = Date.now()): LocateStart | undefined {
  let value: Partial<LocateStart> | null;
  try {
    value = JSON.parse(
      storage()?.getItem(LOCATE_START_KEY) ?? 'null',
    ) as Partial<LocateStart> | null;
  } catch {
    return undefined;
  }
  if (
    !value ||
    typeof value.homeId !== 'string' ||
    !isFigure(value.figure) ||
    typeof value.savedAt !== 'number' ||
    now - value.savedAt > WALK_SESSION_MAX_AGE_MS
  )
    return undefined;
  return {
    homeId: value.homeId,
    figure: value.figure,
    ...(typeof value.place === 'string' && value.place && { place: value.place }),
    savedAt: value.savedAt,
  };
}

export function clearLocateStart(): void {
  storedIfPossible(() => storage()?.removeItem(LOCATE_START_KEY));
}

export function locateStartLabel(start: LocateStart | undefined, now = Date.now()): string {
  if (!start) return 'Walk start: none. Walk the figure in the viewer first.';
  const where = start.place ?? (start.figure.levelId ? 'inside' : 'outside');
  return `Walk start: ${where}, ${Math.round((now - start.savedAt) / 60_000)} min old`;
}
