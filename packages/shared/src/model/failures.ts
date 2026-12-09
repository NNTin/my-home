import { z } from 'zod';
import { ApiError } from './homes';

export const RefusedReason = z.enum([
  'invalid',
  'forbidden',
  'too-large',
  'unsupported',
  'unfit',
  'too-many',
]);
export type RefusedReason = z.infer<typeof RefusedReason>;

export const Conflict = ApiError.extend({
  kind: z.literal('conflict'),
  currentVersion: z.number().int().nonnegative().optional(),
  conflicts: z.array(z.string()),
});
export type Conflict = z.infer<typeof Conflict>;

export const Gone = ApiError.extend({ kind: z.literal('gone') });
export type Gone = z.infer<typeof Gone>;

export const Refused = ApiError.extend({ kind: z.literal('refused'), reason: RefusedReason });
export type Refused = z.infer<typeof Refused>;

export const FailureBody = z.discriminatedUnion('kind', [Conflict, Gone, Refused]);
export type FailureBody = z.infer<typeof FailureBody>;

export const CONFLICT_STATUS = 409;
export const GONE_STATUS = 404;
export const REFUSED_STATUS = {
  invalid: 400,
  forbidden: 403,
  'too-large': 413,
  unsupported: 415,
  unfit: 422,
  'too-many': 429,
} as const satisfies Record<RefusedReason, number>;

export type StatusMeaning =
  | { kind: 'offline' }
  | { kind: 'conflict' }
  | { kind: 'gone' }
  | { kind: 'refused'; reason: RefusedReason };

const reasonOfStatus = new Map<number, RefusedReason>(
  RefusedReason.options.map((reason) => [REFUSED_STATUS[reason], reason]),
);

export function meaningOfStatus(status: number): StatusMeaning {
  if (status === CONFLICT_STATUS) return { kind: 'conflict' };
  if (status === GONE_STATUS) return { kind: 'gone' };
  if (status >= 400 && status < 500) {
    return { kind: 'refused', reason: reasonOfStatus.get(status) ?? 'invalid' };
  }
  return { kind: 'offline' };
}
