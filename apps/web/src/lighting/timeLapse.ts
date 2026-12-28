import { useSyncExternalStore } from 'react';
import { MINUTE_MS } from './sceneTime';

export const LAPSE_RATES = [60, 360, 1440] as const;
export type LapseRate = (typeof LAPSE_RATES)[number];

let rate: LapseRate | undefined;
const listeners = new Set<() => void>();

export const lapseRate = (): LapseRate | undefined => rate;

export function setLapse(next: LapseRate | undefined): void {
  if (rate === next) return;
  rate = next;
  for (const listener of [...listeners]) listener();
}

export const stopLapse = (): void => setLapse(undefined);

export function onLapse(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useLapse = (): LapseRate | undefined => useSyncExternalStore(onLapse, lapseRate);

export const lapseStepMs = (running: LapseRate): number => MINUTE_MS / running;

export function resetLapseForTests(): void {
  rate = undefined;
}
