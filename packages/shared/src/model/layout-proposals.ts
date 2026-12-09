import { z } from 'zod';
import { HomeId, HomeModel, Id } from './home-model';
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
  levelId: Id.optional(),
  operations: z.array(LayoutOperation).max(200),
  placements: z.array(PlacementEdit).max(500).optional(),
  source: ProposalSource,
});
export type LayoutEditInput = z.infer<typeof LayoutEditInput>;

export const LayoutProposal = z.strictObject({
  id: Id,
  version: Version,
  baseRevision: Revision,
  before: HomeModel,
  after: HomeModel,
  affected: z.array(Id),
  operations: z.array(LayoutOperation),
  consequences: z.array(LayoutConsequence),
  source: ProposalSource,
  status: z.enum(['pending', 'accepted', 'rejected']),
  acceptedRevision: Revision.optional(),
  createdPlacements: z.record(Id, Id).optional(),
});
export type LayoutProposal = z.infer<typeof LayoutProposal>;

export const LayoutProposalSummary = z.strictObject({
  id: Id,
  version: Version,
  baseRevision: Revision,
  status: LayoutProposal.shape.status,
  source: ProposalSource,
  changes: z.number().int().nonnegative(),
});
export type LayoutProposalSummary = z.infer<typeof LayoutProposalSummary>;

export const LayoutProposalList = z.strictObject({ items: z.array(LayoutProposalSummary) });
export type LayoutProposalList = z.infer<typeof LayoutProposalList>;

export const LayoutProposalListQuery = z.object({
  source: z.enum(['manual', 'ar']).optional(),
  status: LayoutProposal.shape.status.optional(),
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
  levelId: Id,
  modelSha256: z.string().regex(/^[a-f0-9]{64}$/),
  operations: z.array(LayoutOperation).min(1).max(200),
  source: ProposalSource.options[1],
  leftOut: z.array(z.string().max(300)).max(100).optional(),
});
export type ArLayoutImport = z.infer<typeof ArLayoutImport>;
