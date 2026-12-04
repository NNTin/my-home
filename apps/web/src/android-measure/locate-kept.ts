import type { LocateOutcome } from './locate-report';

export const LOCATES_KEY = 'my-home.android-measure.locates';
export const PENDING_KEY = 'my-home.android-measure.locate-pending';
const VERSION = 2;

export type DepthRequest = 'default' | 'raw';

export interface Pending {
  startedAt: string;
  depth: DepthRequest;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const session = (): Store | undefined => {
  try {
    return globalThis.sessionStorage;
  } catch {
    return undefined;
  }
};

function read(store: Store | undefined, key: string): unknown {
  try {
    return JSON.parse(store?.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function write(store: Store | undefined, key: string, value: unknown) {
  try {
    store?.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

function remove(store: Store | undefined, key: string) {
  try {
    store?.removeItem(key);
  } catch {
    return;
  }
}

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
    typeof (outcome.start as { ageS?: unknown }).ageS === 'number'
  );
};

export function keptLocates(store: Store | undefined = session()): LocateOutcome[] {
  const kept = read(store, LOCATES_KEY) as { v?: unknown; outcomes?: unknown } | null;
  if (!kept || kept.v !== VERSION || !Array.isArray(kept.outcomes)) return [];
  return kept.outcomes.filter(isOutcome);
}

export function keepLocates(
  outcomes: readonly LocateOutcome[],
  store: Store | undefined = session(),
) {
  write(store, LOCATES_KEY, { v: VERSION, outcomes });
}

export function markPending(pending: Pending, store: Store | undefined = session()) {
  write(store, PENDING_KEY, pending);
}

export function clearPending(store: Store | undefined = session()) {
  remove(store, PENDING_KEY);
}

export function takeLeftover(store: Store | undefined = session()): LocateOutcome | undefined {
  const pending = read(store, PENDING_KEY) as Partial<Pending> | null;
  remove(store, PENDING_KEY);
  if (!pending || typeof pending.startedAt !== 'string') return undefined;
  const depth = pending.depth === 'raw' ? 'raw' : 'default';
  return {
    failed: `the session started at ${pending.startedAt} (${depth} depth) did not end normally: the page was reloaded or the browser stopped it`,
  };
}
