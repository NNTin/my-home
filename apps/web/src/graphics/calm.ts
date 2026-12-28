import { useSyncExternalStore } from 'react';
import { useGraphics, type Graphics } from './settings';

const REDUCED = '(prefers-reduced-motion: reduce)';

const reducedQuery = (): MediaQueryList | undefined =>
  typeof window.matchMedia === 'function' ? window.matchMedia(REDUCED) : undefined;

const systemCalm = (): boolean => reducedQuery()?.matches ?? false;

function onSystemCalm(listener: () => void): () => void {
  const query = reducedQuery();
  query?.addEventListener('change', listener);
  return () => query?.removeEventListener('change', listener);
}

export const cameraCalm = (motion: Graphics['motion'], system: boolean): boolean =>
  motion === 'calm' || system;

export function useCalmCamera(): boolean {
  const { motion } = useGraphics(false);
  const system = useSyncExternalStore(onSystemCalm, systemCalm, () => false);
  return cameraCalm(motion, system);
}
