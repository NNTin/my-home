import type { LayoutBaseline, LayoutProposal, LayoutProposalSummary } from '@my-home/shared/layout';
import { layoutApi } from '../api/layout';
import { attempt, savedOrThrow } from '../save';

export async function loadStored(
  homeId: string,
  id: string,
  baseline: LayoutBaseline,
  signal: AbortSignal,
): Promise<LayoutProposal> {
  const proposal = savedOrThrow(await attempt(() => layoutApi.read(homeId, id, signal)));
  if (proposal.status !== 'pending')
    throw new Error('This layout proposal has already been reviewed');
  if (proposal.baseRevision !== baseline.revision)
    throw new Error(
      'This layout proposal was made for an earlier saved layout. Walk again to measure the current one.',
    );
  return proposal;
}

export function levelOf({ before, affected }: LayoutProposal): string | undefined {
  for (const id of affected) {
    const wall = before.walls.find((w) => w.id === id);
    const room = before.rooms.find((r) => r.id === id);
    const opening = before.openings.find((o) => o.id === id);
    const host = opening && before.walls.find((w) => w.id === opening.wallId);
    const level = wall?.levelId ?? room?.levelId ?? host?.levelId;
    if (level) return level;
  }
  return undefined;
}

export async function waitingProposals(homeId: string): Promise<LayoutProposalSummary[]> {
  const outcome = await attempt(() => layoutApi.list(homeId, { source: 'ar', status: 'pending' }));
  return outcome.failure ? [] : savedOrThrow(outcome).items;
}

export const createdBy = (proposal: LayoutProposal) =>
  proposal.status === 'accepted' ? proposal.createdPlacements : undefined;
