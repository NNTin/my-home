import { z } from 'zod';
import { HomeId, HomeModel, Id, LevelId } from './home-model';
import { PlacementEdit } from './layout';
import { LayoutConsequence, LayoutOperation } from './layout-operations';

export const ProposalSource = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('manual') }),
  z.strictObject({
    kind: z.literal('ar'),
    alignment: z.enum(['verified', 'uncertain']),
    evidence: z.array(z.string().trim().min(1).max(160)).max(30).optional(),
  }),
]);
export type ProposalSource = z.infer<typeof ProposalSource>;

const Revision = z.string().min(1).max(100);
const Version = z.number().int().positive();
export const LayoutBaseline = z.strictObject({
  revision: Revision,
  model: HomeModel,
  managed: z.boolean(),
});
export type LayoutBaseline = z.infer<typeof LayoutBaseline>;

export const LayoutEditInput = z.strictObject({
  baseRevision: Revision,
  version: z.number().int().nonnegative(),
  levelId: LevelId.optional(),
  operations: z.array(LayoutOperation).max(200),
  placements: z.array(PlacementEdit).max(500).optional(),
  source: ProposalSource,
});
export type LayoutEditInput = z.infer<typeof LayoutEditInput>;

export const LayoutProposalStatus = z.enum(['pending', 'accepted', 'rejected']);
export type LayoutProposalStatus = z.infer<typeof LayoutProposalStatus>;

export const LayoutProposalContent = z.strictObject({
  id: Id,
  version: Version,
  baseRevision: Revision,
  before: HomeModel,
  after: HomeModel,
  affected: z.array(Id),
  operations: z.array(LayoutOperation),
  placements: z.array(PlacementEdit),
  consequences: z.array(LayoutConsequence),
  source: ProposalSource,
});
export type LayoutProposalContent = z.infer<typeof LayoutProposalContent>;

export const RejectionReason = z.enum(['owner', 'returned-to-git']);
export type RejectionReason = z.infer<typeof RejectionReason>;

export const LayoutProposalOutcome = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('pending') }),
  z.strictObject({
    status: z.literal('accepted'),
    acceptedRevision: Revision,
    createdPlacements: z.record(Id, Id),
  }),
  z.strictObject({ status: z.literal('rejected'), reason: RejectionReason }),
]);
export type LayoutProposalOutcome = z.infer<typeof LayoutProposalOutcome>;

export const LayoutProposal = z.discriminatedUnion('status', [
  LayoutProposalContent.extend(LayoutProposalOutcome.options[0].shape),
  LayoutProposalContent.extend(LayoutProposalOutcome.options[1].shape),
  LayoutProposalContent.extend(LayoutProposalOutcome.options[2].shape),
]);
export type LayoutProposal = z.infer<typeof LayoutProposal>;
export type PendingProposal = Extract<LayoutProposal, { status: 'pending' }>;
export type AcceptedProposal = Extract<LayoutProposal, { status: 'accepted' }>;
export type RejectedProposal = Extract<LayoutProposal, { status: 'rejected' }>;

export const LayoutProposalSummary = z.strictObject({
  id: Id,
  version: Version,
  baseRevision: Revision,
  status: LayoutProposalStatus,
  source: ProposalSource,
  changes: z.number().int().nonnegative(),
});
export type LayoutProposalSummary = z.infer<typeof LayoutProposalSummary>;

export const LayoutProposalList = z.strictObject({ items: z.array(LayoutProposalSummary) });
export type LayoutProposalList = z.infer<typeof LayoutProposalList>;

export const LayoutProposalListQuery = z.object({
  source: z.enum(['manual', 'ar']).optional(),
  status: LayoutProposalStatus.optional(),
});

export const LayoutDecision = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('accept'),
    version: Version,
    manageLayout: z.boolean().optional(),
  }),
  z.strictObject({ action: z.literal('reject'), version: Version }),
]);
export type LayoutDecision = z.infer<typeof LayoutDecision>;

export const LayoutProposalParams = z.object({ homeId: HomeId, proposalId: Id });
export const LayoutProposalQuery = z.object({
  version: z.coerce.number().int().positive().optional(),
});

export const ArLayoutImport = z.strictObject({
  homeId: HomeId,
  levelId: LevelId,
  modelSha256: z.string().regex(/^[a-f0-9]{64}$/),
  operations: z.array(LayoutOperation).min(1).max(200),
  source: ProposalSource.options[1],
  leftOut: z.array(z.string().max(300)).max(100).optional(),
});
export type ArLayoutImport = z.infer<typeof ArLayoutImport>;

export type Decided =
  | { kind: 'repeated'; proposal: LayoutProposal }
  | { kind: 'conflict'; message: string }
  | { kind: 'accept'; proposal: PendingProposal }
  | { kind: 'reject'; proposal: RejectedProposal };

export const contentOf = (proposal: LayoutProposal): LayoutProposalContent => {
  const { id, version, baseRevision, before, after, affected, operations, placements } = proposal;
  const { consequences, source } = proposal;
  return {
    ...{ id, version, baseRevision, before, after, affected },
    ...{ operations, placements, consequences, source },
  };
};

export const outcomeOf = (proposal: LayoutProposal): LayoutProposalOutcome => {
  if (proposal.status === 'accepted') {
    const { acceptedRevision, createdPlacements } = proposal;
    return { status: 'accepted', acceptedRevision, createdPlacements };
  }
  if (proposal.status === 'rejected') return { status: 'rejected', reason: proposal.reason };
  return { status: 'pending' };
};

export function decide(proposal: LayoutProposal, decision: LayoutDecision): Decided {
  const wanted = decision.action === 'accept' ? 'accepted' : 'rejected';
  if (proposal.status === wanted) return { kind: 'repeated', proposal };
  if (proposal.status !== 'pending')
    return { kind: 'conflict', message: `This proposal has already been ${proposal.status}` };
  if (decision.action === 'accept') return { kind: 'accept', proposal };
  return {
    kind: 'reject',
    proposal: { ...contentOf(proposal), status: 'rejected', reason: 'owner' },
  };
}

export const accept = (
  proposal: PendingProposal,
  acceptedRevision: string,
  createdPlacements: Record<string, string>,
): AcceptedProposal => ({
  ...contentOf(proposal),
  status: 'accepted',
  acceptedRevision,
  createdPlacements,
});
