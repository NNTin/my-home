import type { MasksStatus } from '@my-home/shared/masks';
import { RETRY_MOST_MS, RETRY_MS } from './plan';

export type Inference = MasksStatus['inference'] | 'unknown';

interface Sharing {
  signal: AbortSignal;
}

export interface InferenceDeps {
  now(): number;
  read(signal: AbortSignal): Promise<MasksStatus>;
}

interface Known {
  sharing: Sharing;
  inference: Inference;
  reading: boolean;
  nextAt: number;
  failed: number;
}

export function masksInference({ now, read }: InferenceDeps): (sharing: Sharing) => Inference {
  let known: Known | null = null;
  const ask = async (state: Known) => {
    state.reading = true;
    try {
      const { inference } = await read(state.sharing.signal);
      if (!state.sharing.signal.aborted) state.inference = inference;
    } catch {
      state.nextAt = now() + Math.min(RETRY_MOST_MS, RETRY_MS * 2 ** state.failed++);
    } finally {
      state.reading = false;
    }
  };
  return (sharing) => {
    if (known?.sharing !== sharing)
      known = { sharing, inference: 'unknown', reading: false, nextAt: -Infinity, failed: 0 };
    const state = known;
    if (state.inference !== 'unknown' || state.reading || sharing.signal.aborted)
      return state.inference;
    if (now() < state.nextAt) return state.inference;
    void ask(state);
    return state.inference;
  };
}
