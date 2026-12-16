import { Problem } from './problem';

export const WAITING = 2;

export function oneAtATime(waiting = WAITING) {
  let last: Promise<unknown> = Promise.resolve();
  let held = 0;
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (held > waiting) throw new Problem('busy', 'Too many crops are waiting');
    held++;
    const before = last;
    const mine = (async () => {
      await before;
      return task();
    })();
    last = mine.then(
      () => undefined,
      () => undefined,
    );
    try {
      return await mine;
    } finally {
      held--;
    }
  };
}
