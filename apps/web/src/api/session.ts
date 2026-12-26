import { publish } from '../published/states';
import { createScope, latestWins } from '../scope/scope';

export const PROBE_PATH = '/api/whoami';
export const MANIFEST_HREF = '/manifest.webmanifest';

type Listener = () => void;

let known = false;
let signedOut = false;
let confirmedWhileVisible = false;
let unwatch: (() => void) | undefined;
const listeners = new Set<Listener>();
const resumed = new Set<Listener>();
const probes = latestWins();
const sittings = latestWins();

const visibleNow = () => typeof document !== 'undefined' && document.visibilityState === 'visible';

function placeManifest() {
  if (!unwatch) return;
  const link = document.querySelector<HTMLLinkElement>('link[rel=manifest]');
  const wanted = known && !signedOut && confirmedWhileVisible;
  if (wanted && !link) {
    const added = document.createElement('link');
    added.rel = 'manifest';
    added.href = MANIFEST_HREF;
    added.crossOrigin = 'use-credentials';
    document.head.append(added);
  } else if (!wanted && link) {
    link.remove();
  }
}

export function sessionAnswered(signedIn: boolean): void {
  if (signedIn && visibleNow()) confirmedWhileVisible = true;
  const changed = !known || signedIn === signedOut;
  known = true;
  if (!signedIn && !signedOut) sittings.start();
  signedOut = !signedIn;
  placeManifest();
  if (!changed) return;
  publish('session', signedOut ? 'signed-out' : 'signed-in');
  for (const listener of [...listeners]) listener();
}

export function sessionAsked(): (signedIn: boolean) => void {
  const sitting = sittings.current;
  return (signedIn) => {
    if (signedIn && sitting.ended) return;
    sessionAnswered(signedIn);
  };
}

export async function fetchBehindSignOn(url: string, init: RequestInit = {}): Promise<Response> {
  if (signedOut) throw new Error(`${url}: signed out`);
  const answered = sessionAsked();
  const res = await fetch(url, { ...init, redirect: 'manual' });
  answered(res.type !== 'opaqueredirect');
  if (res.type === 'opaqueredirect') throw new Error(`${url}: signed out`);
  return res;
}

async function probe() {
  const run = probes.start();
  const answered = sessionAsked();
  let res: Response;
  try {
    res = await fetch(PROBE_PATH, { redirect: 'manual', cache: 'no-store', signal: run.signal });
  } catch {
    return;
  }
  if (run.ended) return;
  answered(res.type !== 'opaqueredirect');
  if (res.ok && !signedOut && visibleNow()) {
    for (const listener of [...resumed]) listener();
  }
}

export function watchSession(): () => void {
  unwatch?.();
  const scope = createScope();
  scope.listen(document, 'visibilitychange', () => {
    if (visibleNow()) return void probe();
    probes.end();
    confirmedWhileVisible = false;
    placeManifest();
  });
  scope.listen(window, 'focus', () => {
    if (signedOut) void probe();
  });
  const stop = () => {
    probes.end();
    scope.end();
    if (unwatch === stop) unwatch = undefined;
  };
  unwatch = stop;
  placeManifest();
  return stop;
}

export const session = {
  get signedOut() {
    return signedOut;
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  onResume(listener: Listener): () => void {
    resumed.add(listener);
    return () => void resumed.delete(listener);
  },
  whenSignedIn(run: () => void): () => void {
    const once = () => {
      if (signedOut) return;
      listeners.delete(once);
      run();
    };
    listeners.add(once);
    return () => void listeners.delete(once);
  },
  checkAgain: probe,
};

export function resetSessionForTests(): void {
  unwatch?.();
  known = false;
  signedOut = false;
  confirmedWhileVisible = false;
  listeners.clear();
  resumed.clear();
  publish('session', undefined);
}
