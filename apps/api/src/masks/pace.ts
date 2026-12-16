import { MASKS_LIMITS } from '@my-home/shared/masks';
import { refused } from '../core/errors';

export function pace(now: () => number = () => performance.now()) {
  const turns = new Map<string, { at: number; running: boolean }>();
  return async <T>(caller: string, run: () => Promise<T>): Promise<T> => {
    const at = now();
    for (const [name, turn] of turns)
      if (!turn.running && at - turn.at >= MASKS_LIMITS.leastApartMs) turns.delete(name);
    if (turns.has(caller))
      throw refused(
        'too-many',
        `One crop at a time, and ${MASKS_LIMITS.leastApartMs} ms from one to the next`,
      );
    const turn = { at, running: true };
    turns.set(caller, turn);
    try {
      return await run();
    } finally {
      turn.running = false;
    }
  };
}
