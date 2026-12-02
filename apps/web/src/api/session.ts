import { publish } from '../published/states';
import { createScope } from '../scope/scope';

export const PROBE_PATH = '/api/whoami';
export const MANIFEST_HREF = '/manifest.webmanifest';

type Listener = () => void;

let known = false;
let signedOut = false;
let confirmedWhileVisible = false;
let asked = 0;
let heardFrom = 0;
let unwatch: (() => void) | undefined;
const listeners = new Set<Listener>();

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

export function sessionAsked(): (signedIn: boolean) => void {
  const at = ++asked;
  return (signedIn) => {
    if (at < heardFrom) return;
    heardFrom = at;
    heard(signedIn);
  };
}

export const sessionAnswered = (signedIn: boolean): void => sessionAsked()(signedIn);

function heard(signedIn: boolean): void {
  if (signedIn && visibleNow()) confirmedWhileVisible = true;
  const changed = !known || signedIn === signedOut;
  known = true;
  signedOut = !signedIn;
  placeManifest();
  if (!changed) return;
  publish('session', signedOut ? 'signed-out' : 'signed-in');
  for (const listener of [...listeners]) listener();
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
  const answered = sessionAsked();
  try {
    const res = await fetch(PROBE_PATH, { redirect: 'manual', cache: 'no-store' });
    answered(res.type !== 'opaqueredirect');
  } catch {
    return;
  }
}

export function watchSession(): () => void {
  unwatch?.();
  const scope = createScope();
  scope.listen(document, 'visibilitychange', () => {
    if (visibleNow()) return void probe();
    confirmedWhileVisible = false;
    placeManifest();
  });
  scope.listen(window, 'focus', () => {
    if (signedOut) void probe();
  });
  const stop = () => {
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
  asked = 0;
  heardFrom = 0;
  signedOut = false;
  confirmedWhileVisible = false;
  listeners.clear();
  publish('session', undefined);
}
