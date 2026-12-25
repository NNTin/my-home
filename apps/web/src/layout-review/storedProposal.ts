import type { PlacementEdit } from '@my-home/shared';
import type { EditorItem } from '../editor/item';
import { proposedItems } from '../placements/placementEdits';
import type { LayoutBaseline, LayoutProposal, LayoutProposalSummary } from '@my-home/shared/layout';
import { layoutApi } from '../api/layout';
import { attempt, savedOrThrow } from '../save';
import { Said } from '../problem/problem';

export async function loadStored(
  homeId: string,
  id: string,
  baseline: LayoutBaseline,
  signal: AbortSignal,
): Promise<LayoutProposal> {
  const proposal = savedOrThrow(await attempt(() => layoutApi.read(homeId, id, signal)));
  if (proposal.status !== 'pending')
    throw new Said('This layout proposal has already been reviewed');
  if (proposal.baseRevision !== baseline.revision)
    throw new Said(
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

export function furnitureLevel(
  edits: readonly PlacementEdit[],
  items: readonly { id: string; levelId: string }[],
): string | undefined {
  for (const edit of edits) {
    const level =
      (edit.kind === 'remove' ? undefined : edit.body.levelId) ??
      items.find(({ id }) => id === edit.id)?.levelId;
    if (level) return level;
  }
  return undefined;
}

const SEPARATE =
  'Your unsaved furniture changes are not part of this stored proposal. Reject the proposal to keep them, or undo them to accept it.';

interface Furniture {
  beforeItems: EditorItem[];
  afterItems: EditorItem[];
  savedVersions: ReadonlyMap<string, number>;
  placementEdits: PlacementEdit[];
}

export function furnitureReview(
  { beforeItems, afterItems, savedVersions, placementEdits }: Furniture,
  pinned: PlacementEdit[] | undefined,
  reviewed: LayoutProposal | undefined,
) {
  const edits = reviewed?.placements ?? pinned;
  const shown = edits && proposedItems(beforeItems, savedVersions, edits);
  const separate = pinned && placementEdits.length > 0 ? SEPARATE : undefined;
  return {
    beforeItems,
    afterItems: !shown ? afterItems : shown.ok ? shown.items : beforeItems,
    blocked: (shown && !shown.ok ? shown.problem : undefined) ?? separate,
  };
}

export async function waitingProposals(homeId: string): Promise<LayoutProposalSummary[]> {
  const outcome = await attempt(() => layoutApi.list(homeId, { source: 'ar', status: 'pending' }));
  return outcome.failure ? [] : savedOrThrow(outcome).items;
}

export const createdBy = (proposal: LayoutProposal) =>
  proposal.status === 'accepted' ? proposal.createdPlacements : undefined;
