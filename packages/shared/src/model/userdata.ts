import { z } from 'zod';
import {
  CatalogKind,
  formatCm,
  formatDegrees,
  formatPercent,
  ParamValues,
  TypeId,
  type CatalogType,
} from '../catalog';
import { MAX_ELEVATION } from './mounting';
import { Bearing, HomeId, Id } from './home-model';
import { ApiError } from './homes';
import { Subject, SubjectQuery } from './subjects';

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

export const UseState = z.object({
  name: z.string().optional(),
  params: ParamValues,
  levelId: Id.optional(),
  roomId: Id.nullable().optional(),
  position: PlanPosition.optional(),
  rotationY: z.number().optional(),
  mounting: PlacementMounting.optional(),
  elevation: z.number().optional(),
  removed: z.boolean().optional(),
  magneticDeclination: Bearing.nullable().optional(),
});
export type UseState = z.infer<typeof UseState>;

export const Placement = z.object({
  id: Id,
  homeId: HomeId,
  typeId: TypeId,
  name: z.string(),
  levelId: Id,
  roomId: Id.nullable(),
  position: PlanPosition,
  rotationY: z.number(),
  mounting: PlacementMounting.default('floor'),
  elevation: z.number().min(0).default(0),
  params: ParamValues,
  version: z.number().int().positive(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
  removedAt: Timestamp.nullable(),
  purgeAt: Timestamp.nullable(),
});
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
  id: Id,
  homeId: HomeId,
  typeId: TypeId,
  kind: CatalogKind,
  source: z.enum(['git', 'db']),
  name: z.string(),
  levelId: Id.nullable(),
  roomIds: z.array(Id),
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

export const UseKind = z.enum(['placement', 'opening', 'home']);
export type UseKind = z.infer<typeof UseKind>;

export const HistoryAction = z.enum(['create', 'update', 'remove', 'restore', 'undo', 'import']);
export type HistoryAction = z.infer<typeof HistoryAction>;

export const Change = z.object({ field: z.string(), text: z.string() });
export type Change = z.infer<typeof Change>;

export const HistoryEntry = z.object({
  id: z.uuid(),
  homeId: HomeId,
  useId: Id,
  useKind: UseKind,
  action: HistoryAction,
  actor: Actor,
  actorSource: ActorSource,
  actorName: z.string().nullable(),
  at: Timestamp,
  before: UseState.nullable(),
  after: UseState.nullable(),
  changes: z.array(Change),
  undoesId: z.uuid().nullable(),
  undoneById: z.uuid().nullable(),
  canUndo: z.boolean(),
});
export type HistoryEntry = z.infer<typeof HistoryEntry>;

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
export const PlacementParams = z.object({ homeId: HomeId, id: Id });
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
  footprint: z.enum(['rectangle', 'ellipse', 'none']).optional(),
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

export const CreatePlacementBody = z.strictObject({
  typeId: TypeId,
  levelId: Id,
  roomId: Id.nullable().optional(),
  position: PlanPosition,
  rotationY: z.number().default(0),
  mounting: PlacementMounting.optional(),
  elevation: Elevation.optional(),
  params: z.record(z.string(), z.unknown()).default({}),
  name: Name.optional(),
});
export type CreatePlacementBody = z.input<typeof CreatePlacementBody>;

export const UpdatePlacementBody = z.strictObject({
  version: z.number().int().positive(),
  name: Name.optional(),
  levelId: Id.optional(),
  roomId: Id.nullable().optional(),
  position: PlanPosition.optional(),
  rotationY: z.number().optional(),
  mounting: PlacementMounting.optional(),
  elevation: Elevation.optional(),
  params: z.record(z.string(), z.unknown()).optional(),
});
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

export const ListHistoryResponse = z.object({ items: z.array(HistoryEntry) });
export type ListHistoryResponse = z.infer<typeof ListHistoryResponse>;

export const UndoResponse = z.object({ entry: HistoryEntry, use: Use });
export type UndoResponse = z.infer<typeof UndoResponse>;

export const UndoHomeSettingsResponse = z.object({ entry: HistoryEntry, settings: HomeSettings });
export type UndoHomeSettingsResponse = z.infer<typeof UndoHomeSettingsResponse>;

export const UndoHistoryEntryResponse = z.union([UndoResponse, UndoHomeSettingsResponse]);
export type UndoHistoryEntryResponse = z.infer<typeof UndoHistoryEntryResponse>;

export const UseConflict = ApiError.extend({
  currentVersion: z.number().int().nonnegative(),
  conflicts: z.array(z.string()),
});
export type UseConflict = z.infer<typeof UseConflict>;

export const MAX_NOTE_LENGTH = 4000;
const NoteBody = z.string().trim().min(1).max(MAX_NOTE_LENGTH);

export const Note = z.object({
  id: z.uuid(),
  homeId: HomeId.nullable(),
  subject: Subject,
  body: NoteBody,
  createdBy: Actor,
  updatedBy: Actor,
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type Note = z.infer<typeof Note>;

export const NoteParams = z.object({ id: z.uuid() });

export const ListNotesQuery = z.object({ subject: SubjectQuery, homeId: HomeId.optional() });
export type ListNotesQuery = z.input<typeof ListNotesQuery>;

export const ListNotesResponse = z.object({ items: z.array(Note) });
export type ListNotesResponse = z.infer<typeof ListNotesResponse>;

export const CreateNoteBody = z.strictObject({
  subject: Subject,
  homeId: HomeId.nullish(),
  body: NoteBody,
});
export type CreateNoteBody = z.input<typeof CreateNoteBody>;

export const UpdateNoteBody = z.strictObject({ body: NoteBody });
export type UpdateNoteBody = z.input<typeof UpdateNoteBody>;

const DEG = 180 / Math.PI;

const formatValue = (type: CatalogType | undefined, key: string, value: string | number) => {
  const spec = type?.params[key];
  if (spec?.type === 'length' && typeof value === 'number') return formatCm(value);
  if (spec?.type === 'fraction' && typeof value === 'number') return formatPercent(value);
  if (spec?.type === 'angle' && typeof value === 'number') return formatDegrees(value);
  if (spec?.type === 'choice')
    return spec.options.find((o) => o.value === value)?.label ?? String(value);
  if (typeof value === 'string') return value.toLowerCase();
  return String(value);
};

const paramValue = (type: CatalogType | undefined, params: ParamValues, key: string) =>
  params[key] ?? type?.params[key]?.default;

export function describeChanges(
  type: CatalogType | undefined,
  before: UseState | null,
  after: UseState | null,
  names: { roomName?: string; levelName?: string } = {},
): Change[] {
  if (!after) return [];
  if (!before) {
    return [{ field: 'created', text: names.roomName ? `placed in ${names.roomName}` : 'placed' }];
  }
  const changes: Change[] = [];
  if (before.name !== undefined && after.name !== undefined && before.name !== after.name) {
    changes.push({ field: 'name', text: `renamed '${before.name}' → '${after.name}'` });
  }
  if (before.levelId !== undefined && after.levelId !== undefined) {
    if (before.levelId !== after.levelId) {
      changes.push({ field: 'levelId', text: `moved to ${names.levelName ?? after.levelId}` });
    }
  }
  if (before.position && after.position) {
    const d = Math.hypot(
      after.position.x - before.position.x,
      after.position.z - before.position.z,
    );
    if (d > 0) changes.push({ field: 'position', text: `moved ${d.toFixed(1)} m` });
  }
  if (before.roomId !== undefined && after.roomId !== undefined) {
    if (before.roomId !== after.roomId) {
      changes.push({
        field: 'roomId',
        text:
          after.roomId === null
            ? 'moved out of every room'
            : `moved to ${names.roomName ?? after.roomId}`,
      });
    }
  }
  if (before.rotationY !== undefined && after.rotationY !== undefined) {
    let deg = ((after.rotationY - before.rotationY) * DEG) % 360;
    if (deg > 180) deg -= 360;
    if (deg <= -180) deg += 360;
    const rounded = Math.round(deg);
    if (rounded !== 0) changes.push({ field: 'rotationY', text: `rotated ${rounded}°` });
  }
  if (after.mounting !== undefined && (before.mounting ?? 'floor') !== after.mounting) {
    const text = { floor: 'on the floor', wall: 'on a wall', ceiling: 'under the ceiling' };
    changes.push({
      field: 'mounting',
      text: `mounted ${text[before.mounting ?? 'floor']} → ${text[after.mounting]}`,
    });
  }
  if (after.elevation !== undefined && (before.elevation ?? 0) !== after.elevation) {
    const delta = after.elevation - (before.elevation ?? 0);
    changes.push({
      field: 'elevation',
      text: `${delta > 0 ? 'raised' : 'lowered'} to ${formatCm(after.elevation)} above the floor`,
    });
  }
  const keys = [...new Set([...Object.keys(before.params), ...Object.keys(after.params)])];
  const order = type ? Object.keys(type.params) : [];
  keys.sort((a, b) => {
    const [ia, ib] = [order.indexOf(a), order.indexOf(b)];
    return (ia < 0 ? Infinity : ia) - (ib < 0 ? Infinity : ib) || a.localeCompare(b);
  });
  for (const key of keys) {
    const [b, a] = [before.params[key], after.params[key]];
    if (b === a) continue;
    const label = (type?.params[key]?.label ?? key).toLowerCase();
    const from = paramValue(type, before.params, key);
    const to = paramValue(type, after.params, key);
    const show = (v: string | number | undefined) =>
      v === undefined ? 'unset' : formatValue(type, key, v);
    const reset = a === undefined && to !== undefined ? ' (default)' : '';
    changes.push({ field: `params.${key}`, text: `${label} ${show(from)} → ${show(to)}${reset}` });
  }
  if (after.magneticDeclination !== undefined) {
    const [b, a] = [before.magneticDeclination ?? null, after.magneticDeclination];
    const show = (v: Bearing | null) => (v === null ? 'from the home model' : `${v.value}°`);
    if (b?.value !== a?.value || b?.source !== a?.source) {
      changes.push({
        field: 'magneticDeclination',
        text: `magnetic declination ${show(b)} → ${show(a)}`,
      });
    }
  }
  if (before.removed !== after.removed && after.removed !== undefined) {
    changes.push({ field: 'removed', text: after.removed ? 'moved to the trash' : 'restored' });
  }
  return changes;
}
