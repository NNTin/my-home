import type { LiveStatusState } from '@my-home/shared/live';

export interface StatusOf {
  readonly statusId: string;
  readonly state: LiveStatusState;
}

const RANK: Readonly<Record<LiveStatusState, number>> = {
  unknown: 0,
  ok: 1,
  degraded: 2,
  down: 3,
};

export const worst = (states: readonly LiveStatusState[]): LiveStatusState =>
  states.reduce<LiveStatusState>((a, b) => (RANK[b] > RANK[a] ? b : a), 'unknown');
