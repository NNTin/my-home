import { publisher } from '../published/states';
import { createScope, type Scope } from '../scope/scope';

export type NativeState = 'absent' | 'binding' | 'bound' | 'lost';

export interface NativeArrival {
  origin: string;
  source: 'none' | 'this-window' | 'another-window';
  data: string;
  ports: number;
}

type TextListener = (text: string) => void;
type ChangeListener = () => void;

interface Held {
  port: MessagePort;
  arrival: NativeArrival;
}

const published = publisher('native');
const texts = new Set<TextListener>();
const changes = new Set<ChangeListener>();
let state: NativeState = 'absent';
let held: Held | undefined;
let watching: Scope | undefined;

const set = (next: NativeState) => {
  if (state === next) return;
  state = next;
  published.set(next);
  for (const listener of [...changes]) listener();
};

const fromTheApp = (origin: string, own: string) =>
  origin === own || origin.startsWith('android-app://');

const sourceOf = (event: MessageEvent): NativeArrival['source'] =>
  event.source === null ? 'none' : event.source === window ? 'this-window' : 'another-window';

const describe = (data: unknown) => (typeof data === 'string' ? data.slice(0, 80) : typeof data);

export function watchNative(own = window.location.origin): () => void {
  watching?.end();
  const scope = createScope();
  watching = scope;
  published.set(state);
  scope.listen(window, 'message', (event) => {
    if (held !== undefined || event.ports.length !== 1 || !fromTheApp(event.origin, own)) return;
    const port = event.ports[0]!;
    held = {
      port,
      arrival: {
        origin: event.origin,
        source: sourceOf(event),
        data: describe(event.data),
        ports: event.ports.length,
      },
    };
    port.onmessage = (message) => {
      if (typeof message.data !== 'string') return;
      if (state === 'binding' || state === 'lost') set('bound');
      for (const listener of [...texts]) listener(message.data);
    };
    set('binding');
  });
  scope.onEnd(() => {
    if (held) held.port.onmessage = null;
    held = undefined;
    state = 'absent';
    published.clear();
  });
  return () => scope.end();
}

export const nativePort = {
  state: () => state,
  arrival: () => held?.arrival,
  post(text: string): boolean {
    if (!held) return false;
    held.port.postMessage(text);
    return true;
  },
  lost() {
    if (held) set('lost');
  },
  onText(listener: TextListener): () => void {
    texts.add(listener);
    return () => texts.delete(listener);
  },
  onChange(listener: ChangeListener): () => void {
    changes.add(listener);
    return () => changes.delete(listener);
  },
};
