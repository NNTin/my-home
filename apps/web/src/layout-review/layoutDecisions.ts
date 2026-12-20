import type { HomeModel, Placement } from '@my-home/shared';
import type { LayoutBaseline, LayoutDecision, LayoutProposal } from '@my-home/shared/layout';
import { layoutApi } from '../api/layout';
import { attempt, savedOrThrow } from '../save';
import type { Scope } from '../scope/scope';
import { backToGit, refreshed, type Refreshed } from './gitLayout';
import { createdBy } from './storedProposal';

export interface DecisionOptions {
  homeId: string;
  id: string;
  dirty: boolean;
  prepared: { proposal: LayoutProposal; stored: boolean } | undefined;
  run(task: (scope: Scope) => Promise<void>): Promise<void>;
  reset(): void;
  adopted(saved: LayoutBaseline): void;
  onAccept(
    model: HomeModel | undefined,
    items: Placement[],
    created?: Record<string, string>,
  ): void;
  onReject(): void;
}

export function layoutDecisions(options: DecisionOptions) {
  const { homeId, prepared, run, reset } = options;

  function adopt(
    { model, items, saved }: Refreshed,
    scope: Scope,
    created?: Record<string, string>,
  ) {
    if (scope.ended) return;
    options.adopted(saved);
    reset();
    options.onAccept(model, items, created);
  }

  function decide(decision: LayoutDecision) {
    void run(async (scope) => {
      const decided = savedOrThrow(
        await attempt(() => layoutApi.decide(homeId, options.id, decision, scope.signal)),
      );
      if (scope.ended) return;
      if (decision.action === 'reject') {
        if (!prepared?.stored) options.onReject();
        reset();
        return;
      }
      adopt(await refreshed(homeId, scope, options.dirty), scope, createdBy(decided));
    });
  }

  return {
    decide,
    returnToGit: () => run(async (scope) => adopt(await backToGit(homeId, scope), scope)),
    reject() {
      if (prepared) return decide({ action: 'reject', version: prepared.proposal.version });
      options.onReject();
      reset();
    },
  };
}
