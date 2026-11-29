import { failureOf, type Failure } from '../api';

export type Outcome<T> = { saved: T; failure?: undefined } | { failure: Failure };

export async function attempt<T>(write: () => Promise<T>): Promise<Outcome<T>> {
  try {
    return { saved: await write() };
  } catch (err) {
    return { failure: failureOf(err) };
  }
}

export class SaveFailed extends Error {
  constructor(readonly failure: Failure) {
    super(failure.message);
    this.name = 'SaveFailed';
  }
}

export function savedOrThrow<T>(outcome: Outcome<T>): T {
  if (outcome.failure) throw new SaveFailed(outcome.failure);
  return outcome.saved;
}
