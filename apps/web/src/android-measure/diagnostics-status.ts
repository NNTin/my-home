import { useSyncExternalStore } from 'react';

let text: string | undefined;
const listeners = new Set<() => void>();

function show(next: string) {
  text = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export async function noteDiagnostics(sent: Promise<string>): Promise<void> {
  show('Sending diagnostics…');
  show(await sent);
}

export const useDiagnosticsStatus = (): string | undefined =>
  useSyncExternalStore(subscribe, () => text);
