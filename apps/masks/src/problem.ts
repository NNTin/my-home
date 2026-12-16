import type { MasksProblem } from '@my-home/shared/masks';

export class Problem extends Error {
  constructor(
    readonly kind: MasksProblem['kind'],
    message: string,
  ) {
    super(message);
  }
}

export const STATUS = { invalid: 400, busy: 503, starting: 503, failed: 500 } as const;

export const problemOf = (error: unknown): MasksProblem =>
  error instanceof Problem
    ? { kind: error.kind, message: error.message }
    : { kind: 'failed', message: 'The crop could not be read by the models' };
