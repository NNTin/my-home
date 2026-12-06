import { z } from 'zod';
import { HomeId, HomeModel, Id, Opening, Room, Wall, type Polygon } from './home-model';
import { CreatePlacementBody, UpdatePlacementBody } from './userdata';

export const GeometryEdits = z.strictObject({
  rooms: z.array(Room).max(500).optional(),
  walls: z.array(Wall).max(500).optional(),
  openings: z.array(Opening).max(500).optional(),
});
export type GeometryEdits = z.infer<typeof GeometryEdits>;

export const PlacementEdit = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('create'), id: Id, body: CreatePlacementBody }),
  z.strictObject({ kind: z.literal('update'), id: Id, body: UpdatePlacementBody }),
  z.strictObject({ kind: z.literal('remove'), id: Id, version: z.number().int().positive() }),
]);
export type PlacementEdit = z.infer<typeof PlacementEdit>;

export const ProposalSource = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('manual') }),
  z.strictObject({
    kind: z.literal('ar'),
    alignment: z.enum(['verified', 'uncertain']),
    evidence: z.array(z.string().trim().min(1).max(160)).max(30).optional(),
  }),
]);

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
  geometry: GeometryEdits,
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

type Point = [number, number];
const cross = (a: Point, b: Point, c: Point) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const separates = (a: number, b: number, c: number, d: number) =>
  Math.max(a, b) < Math.min(c, d) || Math.max(c, d) < Math.min(a, b);

function intersects(a: Point, b: Point, c: Point, d: Point) {
  return (
    !separates(a[0], b[0], c[0], d[0]) &&
    !separates(a[1], b[1], c[1], d[1]) &&
    cross(a, b, c) * cross(a, b, d) <= 0 &&
    cross(c, d, a) * cross(c, d, b) <= 0
  );
}

export function validRoomOutline(outline: Polygon) {
  const points = outline.map(({ x, z }): Point => [x.value, z.value]);
  const first = points[0];
  if (!first || points.length > 1000) return false;
  const next = [...points.slice(1), first];
  const edges = points.map((a, i) => [a, next[i] ?? first] as const);
  const twiceArea = edges.reduce((total, [a, b]) => total + cross(first, a, b), 0);
  return (
    Math.abs(twiceArea) > 1e-8 &&
    edges.every(
      ([a, b], i) =>
        (a[0] !== b[0] || a[1] !== b[1]) &&
        !edges.some(
          ([c, d], j) => j > i + 1 && (i > 0 || j < edges.length - 1) && intersects(a, b, c, d),
        ),
    )
  );
}
