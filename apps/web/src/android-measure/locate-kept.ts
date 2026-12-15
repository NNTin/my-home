import {
  LOCATE_KEPT_VERSION,
  StoredLocatePending,
  StoredLocates,
} from '@my-home/shared/locate-kept';
import { readStored, removeStored, storedValue, writeStored, type Store } from '../storage/stored';
import type { LocateOutcome } from './locate-report';

export const LOCATES_KEY = 'my-home.android-measure.locates';
export const PENDING_KEY = 'my-home.android-measure.locate-pending';

export type DepthRequest = 'default' | 'raw';

export interface Pending {
  startedAt: string;
  depth: DepthRequest;
}

type Where = Store | 'session';

const WALKING_COUNTS = [
  'evaluations',
  'rooms',
  'views',
  'noDepth',
  'searches',
  'wide',
  'losses',
  'lostMs',
];

const isWalking = (value: unknown): boolean => {
  if (value === undefined) return true;
  if (!value || typeof value !== 'object') return false;
  const walking = value as Record<string, unknown>;
  return (
    WALKING_COUNTS.every((key) => typeof walking[key] === 'number') &&
    Boolean(walking.searchMs) &&
    typeof walking.searchMs === 'object'
  );
};

const isOutcome = (value: unknown): value is LocateOutcome => {
  if (!value || typeof value !== 'object') return false;
  const outcome = value as Record<string, unknown>;
  if (typeof outcome.failed === 'string') return true;
  return (
    typeof outcome.supported === 'boolean' &&
    ['depth', 'map', 'fix', 'checks', 'taps', 'start', 'frame'].every(
      (key) => outcome[key] && typeof outcome[key] === 'object',
    ) &&
    Array.isArray((outcome.fix as { tries?: unknown }).tries) &&
    typeof (outcome.start as { ageS?: unknown }).ageS === 'number' &&
    isWalking(outcome.walking)
  );
};

export function keptLocates(store: Where = 'session'): LocateOutcome[] {
  return (
    storedValue(readStored(LOCATES_KEY, StoredLocates, store))?.outcomes.filter(isOutcome) ?? []
  );
}

export function keepLocates(outcomes: readonly LocateOutcome[], store: Where = 'session') {
  writeStored(
    LOCATES_KEY,
    StoredLocates,
    { v: LOCATE_KEPT_VERSION, outcomes: [...outcomes] },
    store,
  );
}

export function markPending(pending: Pending, store: Where = 'session') {
  writeStored(PENDING_KEY, StoredLocatePending, { v: LOCATE_KEPT_VERSION, ...pending }, store);
}

export function clearPending(store: Where = 'session') {
  removeStored(PENDING_KEY, store);
}

export function takeLeftover(store: Where = 'session'): LocateOutcome | undefined {
  const pending = storedValue(readStored(PENDING_KEY, StoredLocatePending, store));
  removeStored(PENDING_KEY, store);
  if (!pending) return undefined;
  return {
    failed: `the session started at ${pending.startedAt} (${pending.depth} depth) did not end normally: the page was reloaded or the browser stopped it`,
  };
}
