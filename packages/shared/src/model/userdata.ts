import { z } from 'zod';
import { CatalogKind, ParamValues, TypeId } from '../catalog';
import { MAX_ELEVATION } from './mounting';
import { Bearing, HomeId, Id, LevelId, PlacementId, RoomId, UseId } from './home-model';
import { ApiError } from './homes';
import { SubjectQuery, TypeSubject, UseSubject } from './subjects';

const Timestamp = z.iso.datetime({ offset: true });
const Name = z.string().trim().min(1).max(200);

export const PlanPosition = z.strictObject({ x: z.number(), z: z.number() });
export type PlanPosition = z.infer<typeof PlanPosition>;

export const PlacementMounting = z.enum(['floor', 'wall', 'ceiling']);
export type PlacementMounting = z.infer<typeof PlacementMounting>;

export const Elevation = z.number().min(0).max(MAX_ELEVATION);

export const Actor = z.enum(['owner', 'agent', 'system']);
export type Actor = z.infer<typeof Actor>;

export const ActorSource = z.enum(['identity', 'declared', 'default']);
export type ActorSource = z.infer<typeof ActorSource>;

export const CEILING_ELEVATION =
  'A piece under the ceiling has no elevation: it hangs at the ceiling';

export const ceilingRule = (
  mount: { mounting?: PlacementMounting | undefined; elevation?: number | undefined },
  ctx: z.RefinementCtx,
) => {
  if (mount.mounting === 'ceiling' && mount.elevation !== undefined && mount.elevation !== 0) {
    ctx.addIssue({ code: 'custom', path: ['elevation'], message: CEILING_ELEVATION });
  }
};

export const PlacementVersion = z.number().int().positive();

export const PlacementTrash = z.strictObject({ removedAt: Timestamp, purgeAt: Timestamp });
export type PlacementTrash = z.infer<typeof PlacementTrash>;

export const Placement = z
  .object({
    id: PlacementId,
    homeId: HomeId,
    typeId: TypeId,
    name: z.string(),
    levelId: LevelId,
    roomId: RoomId.nullable(),
    position: PlanPosition,
    rotationY: z.number(),
    mounting: PlacementMounting.default('floor'),
    elevation: z.number().min(0).default(0),
    params: ParamValues,
    version: PlacementVersion,
    createdAt: Timestamp,
    updatedAt: Timestamp,
    trash: PlacementTrash.nullable(),
  })
  .superRefine(ceilingRule);
export type Placement = z.infer<typeof Placement>;

export const OpeningOverride = z.object({
  homeId: HomeId,
  useId: Id,
  typeId: TypeId,
  params: ParamValues,
  version: z.number().int().positive(),
  updatedAt: Timestamp,
});
export type OpeningOverride = z.infer<typeof OpeningOverride>;

export const UseStatus = z.enum(['ok', 'needs-attention']);
export type UseStatus = z.infer<typeof UseStatus>;

export const Use = z.object({
  id: UseId,
  homeId: HomeId,
  typeId: TypeId,
  kind: CatalogKind,
  source: z.enum(['git', 'db']),
  name: z.string(),
  levelId: LevelId.nullable(),
  roomIds: z.array(RoomId),
  where: z.string(),
  overrides: ParamValues,
  effective: ParamValues,
  version: z.number().int().nonnegative(),
  status: UseStatus,
  problems: z.array(z.string()),
  updatedAt: Timestamp.nullable(),
  removedAt: Timestamp.nullable(),
});
export type Use = z.infer<typeof Use>;

export const HomeSettings = z.object({
  homeId: HomeId,
  magneticDeclination: Bearing.nullable(),
  version: z.number().int().nonnegative(),
  updatedAt: Timestamp.nullable(),
});
export type HomeSettings = z.infer<typeof HomeSettings>;

export const PutHomeSettingsBody = z.strictObject({
  version: z.number().int().nonnegative(),
  magneticDeclination: Bearing.nullable(),
});
export type PutHomeSettingsBody = z.infer<typeof PutHomeSettingsBody>;

export const UseHomeParams = z.object({ homeId: HomeId });
export const HomeSettingsParams = UseHomeParams;
export const PlacementParams = z.object({ homeId: HomeId, id: PlacementId });
export const UseParams = z.object({ homeId: HomeId, useId: Id });
export const HistoryEntryParams = z.object({ homeId: HomeId, useId: Id, entryId: z.uuid() });

export const WhoAmIResponse = z.object({
  username: z.string().nullable(),
  actor: Actor,
  actorSource: ActorSource,
});
export type WhoAmIResponse = z.infer<typeof WhoAmIResponse>;

const ParamSpecSummary = z.looseObject({
  type: z.enum(['color', 'length', 'count', 'number', 'fraction', 'angle', 'choice']),
  tier: z.enum(['basic', 'design']),
  label: z.string(),
  default: z.union([z.string(), z.number()]),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
  unit: z.string().optional(),
  options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
  finish: z.literal(true).optional(),
});

export const CatalogTypeSummary = z.object({
  id: TypeId,
  kind: CatalogKind,
  family: z.enum([
    'window',
    'door',
    'gate',
    'furniture',
    'kitchen',
    'appliance',
    'bath',
    'decor',
    'electric',
    'fixture',
    'garden',
  ]),
  name: z.string(),
  description: z.string(),
  icon: z.string(),
  category: z.string().optional(),
  placement: z.enum(['wall', 'roof', 'fence', 'floor']),
  mounting: z.enum(['floor', 'wall', 'ceiling']).optional(),
  elevation: z.number().optional(),
  openingTypes: z.array(z.string()).optional(),
  params: z.record(z.string(), ParamSpecSummary),
  snapping: z.object({ wall: z.enum(['back', 'any', 'none']) }).optional(),
  footprint: z.enum(['rectangle', 'ellipse', 'corner', 'chamfer', 'none']).optional(),
  light: z.object({ rgb: z.string() }).optional(),
});
export type CatalogTypeSummary = z.infer<typeof CatalogTypeSummary>;

export const ListCatalogTypesResponse = z.object({ items: z.array(CatalogTypeSummary) });
export type ListCatalogTypesResponse = z.infer<typeof ListCatalogTypesResponse>;

export const CatalogUsageResponse = z.object({ counts: z.record(z.string(), z.number().int()) });
export type CatalogUsageResponse = z.infer<typeof CatalogUsageResponse>;

export const ListUsesQuery = z.object({
  typeId: TypeId.optional(),
  status: UseStatus.optional(),
});
export type ListUsesQuery = z.infer<typeof ListUsesQuery>;

export const ListUsesResponse = z.object({ items: z.array(Use) });
export type ListUsesResponse = z.infer<typeof ListUsesResponse>;

export const ListPlacementsQuery = z.object({ include: z.literal('removed').optional() });
export type ListPlacementsQuery = z.infer<typeof ListPlacementsQuery>;

export const ListPlacementsResponse = z.object({ items: z.array(Placement) });
export type ListPlacementsResponse = z.infer<typeof ListPlacementsResponse>;

const onTheCeiling = { mounting: z.literal('ceiling'), elevation: z.literal(0).optional() };
const onFloorOrWall = {
  mounting: z.enum(['floor', 'wall']).optional(),
  elevation: Elevation.optional(),
};

export const PlacementMount = z.union([
  z.strictObject(onTheCeiling),
  z.strictObject({ ...onFloorOrWall, mounting: z.enum(['floor', 'wall']), elevation: Elevation }),
]);
export type PlacementMount = z.infer<typeof PlacementMount>;

const createFields = {
  typeId: TypeId,
  levelId: LevelId,
  position: PlanPosition,
  rotationY: z.number().default(0),
  params: z.record(z.string(), z.unknown()).default({}),
  name: Name.optional(),
};

export const CreatePlacementBody = z.union([
  z.strictObject({ ...createFields, ...onTheCeiling }),
  z.strictObject({ ...createFields, ...onFloorOrWall }),
]);
export type CreatePlacementBody = z.input<typeof CreatePlacementBody>;

const updateFields = {
  version: PlacementVersion,
  name: Name.optional(),
  levelId: LevelId.optional(),
  position: PlanPosition.optional(),
  rotationY: z.number().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
};

export const UpdatePlacementBody = z.union([
  z.strictObject({ ...updateFields, ...onTheCeiling }),
  z.strictObject({ ...updateFields, ...onFloorOrWall }),
]);
export type UpdatePlacementBody = z.infer<typeof UpdatePlacementBody>;

export const RemovePlacementQuery = z.object({ version: z.coerce.number().int().positive() });
export type RemovePlacementQuery = z.infer<typeof RemovePlacementQuery>;

export const PutOpeningOverrideBody = z.strictObject({
  version: z.number().int().nonnegative(),
  params: z.record(z.string(), z.unknown()),
});
export type PutOpeningOverrideBody = z.infer<typeof PutOpeningOverrideBody>;

export const ListOpeningOverridesResponse = z.object({ items: z.array(OpeningOverride) });
export type ListOpeningOverridesResponse = z.infer<typeof ListOpeningOverridesResponse>;

export const UseConflict = ApiError.extend({
  currentVersion: z.number().int().nonnegative(),
  conflicts: z.array(z.string()),
});
export type UseConflict = z.infer<typeof UseConflict>;

export const MAX_NOTE_LENGTH = 4000;
const NoteBody = z.string().trim().min(1).max(MAX_NOTE_LENGTH);

const noteFields = {
  id: z.uuid(),
  body: NoteBody,
  createdBy: Actor,
  updatedBy: Actor,
  createdAt: Timestamp,
  updatedAt: Timestamp,
};

export const Note = z.union([
  z.object({ ...noteFields, homeId: z.null(), subject: TypeSubject }),
  z.object({ ...noteFields, homeId: HomeId, subject: UseSubject }),
]);
export type Note = z.infer<typeof Note>;

export const NoteParams = z.object({ id: z.uuid() });

export const ListNotesQuery = z
  .object({ subject: SubjectQuery, homeId: HomeId.optional() })
  .refine((query) => query.subject.kind === 'type' || query.homeId !== undefined, {
    path: ['homeId'],
    message: 'A use note is listed in its home: homeId is required for a use subject',
  });
export type ListNotesQuery = z.input<typeof ListNotesQuery>;

export const ListNotesResponse = z.object({ items: z.array(Note) });
export type ListNotesResponse = z.infer<typeof ListNotesResponse>;

export const CreateNoteBody = z.union([
  z.strictObject({ subject: TypeSubject, homeId: z.null().optional(), body: NoteBody }),
  z.strictObject({ subject: UseSubject, homeId: HomeId, body: NoteBody }),
]);
export type CreateNoteBody = z.input<typeof CreateNoteBody>;

export const UpdateNoteBody = z.strictObject({ body: NoteBody });
export type UpdateNoteBody = z.input<typeof UpdateNoteBody>;
