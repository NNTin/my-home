import { z } from 'zod';
import { HomeId, HomeModel, Id, Opening, Room, Wall } from './home-model';
import { PlacementEdit } from './layout';
import { LayoutConsequence, LayoutOperation } from './layout-operations';

export const GeometryEdits = z.strictObject({
  rooms: z.array(Room).max(500).optional(),
  walls: z.array(Wall).max(500).optional(),
  openings: z.array(Opening).max(500).optional(),
});
export type GeometryEdits = z.infer<typeof GeometryEdits>;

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

export const ArGeometryImport = z.strictObject({
  homeId: HomeId,
  levelId: Id,
  modelSha256: z.string().regex(/^[a-f0-9]{64}$/),
  geometry: GeometryEdits,
  source: ProposalSource.options[1],
});
export type ArGeometryImport = z.infer<typeof ArGeometryImport>;

function replaceFeatures<T extends { id: string }>(saved: T[], edited: T[] | undefined) {
  if (!edited?.length) return saved;
  const byId = new Map(saved.map((feature) => [feature.id, feature]));
  for (const feature of edited) byId.set(feature.id, feature);
  return [...byId.values()];
}

export function previewGeometry(model: HomeModel, changes: GeometryEdits): HomeModel {
  return {
    ...model,
    rooms: replaceFeatures(model.rooms, changes.rooms),
    walls: replaceFeatures(model.walls, changes.walls),
    openings: replaceFeatures(model.openings, changes.openings),
  };
}
