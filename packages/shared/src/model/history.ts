import { z } from 'zod';
import { formatCm, formatDegrees, formatPercent, ParamValues, type ListedType } from '../catalog';
import { Bearing, HomeId, Id, LevelId, RoomId } from './home-model';
import {
  Actor,
  ActorSource,
  ceilingRule,
  HomeSettings,
  PlacementMounting,
  PlanPosition,
  Use,
} from './userdata';

const Timestamp = z.iso.datetime({ offset: true });

export const StoredUseState = z.object({
  name: z.string().optional(),
  params: ParamValues,
  levelId: LevelId.optional(),
  roomId: RoomId.nullable().optional(),
  position: PlanPosition.optional(),
  rotationY: z.number().optional(),
  mounting: PlacementMounting.optional(),
  elevation: z.number().optional(),
  removed: z.boolean().optional(),
  magneticDeclination: Bearing.nullable().optional(),
});
export type StoredUseState = z.infer<typeof StoredUseState>;

const PlacementShape = StoredUseState.omit({ magneticDeclination: true }).superRefine(ceilingRule);
const OverrideShape = z.object({ params: ParamValues });
const HomeSettingsShape = z.object({
  params: ParamValues,
  magneticDeclination: Bearing.nullable(),
});

export const PlacementState = PlacementShape.brand<'PlacementState'>();
export type PlacementState = z.infer<typeof PlacementState>;

export const OverrideState = OverrideShape.brand<'OverrideState'>();
export type OverrideState = z.infer<typeof OverrideState>;

export const HomeSettingsState = HomeSettingsShape.brand<'HomeSettingsState'>();
export type HomeSettingsState = z.infer<typeof HomeSettingsState>;

export const UseKind = z.enum(['placement', 'opening', 'home']);
export type UseKind = z.infer<typeof UseKind>;

export const UseStates = {
  placement: PlacementState,
  opening: OverrideState,
  home: HomeSettingsState,
} as const;
export type StateOf<K extends UseKind> = z.infer<(typeof UseStates)[K]>;

export const parseUseState: { [K in UseKind]: (value: unknown) => StateOf<K> } = {
  placement: (value) => PlacementState.parse(value),
  opening: (value) => OverrideState.parse(value),
  home: (value) => HomeSettingsState.parse(value),
};

export const UseState = z.union([PlacementState, OverrideState, HomeSettingsState]);
export type UseState = z.infer<typeof UseState>;

export const HistoryAction = z.enum(['create', 'update', 'remove', 'restore', 'undo', 'import']);
export type HistoryAction = z.infer<typeof HistoryAction>;

export const Change = z.object({ field: z.string(), text: z.string() });
export type Change = z.infer<typeof Change>;

const entryFields = {
  id: z.uuid(),
  homeId: HomeId,
  useId: Id,
  actorName: z.string().nullable(),
  at: Timestamp,
  changes: z.array(Change),
  undoesId: z.uuid().nullable(),
  undoneById: z.uuid().nullable(),
};

const knownFields = {
  ...entryFields,
  action: HistoryAction,
  actor: Actor,
  actorSource: ActorSource,
  canUndo: z.boolean(),
};

export const PlacementHistoryEntry = z.object({
  ...knownFields,
  useKind: z.literal('placement'),
  before: PlacementShape.nullable(),
  after: PlacementShape.nullable(),
});

export const OverrideHistoryEntry = z.object({
  ...knownFields,
  useKind: z.literal('opening'),
  before: OverrideShape.nullable(),
  after: OverrideShape.nullable(),
});

export const HomeSettingsHistoryEntry = z.object({
  ...knownFields,
  useKind: z.literal('home'),
  before: HomeSettingsShape.nullable(),
  after: HomeSettingsShape.nullable(),
});

export const KnownHistoryEntry = z
  .discriminatedUnion('useKind', [
    PlacementHistoryEntry,
    OverrideHistoryEntry,
    HomeSettingsHistoryEntry,
  ])
  .superRefine((entry, ctx) => {
    if ((entry.action === 'create' || entry.action === 'import') && entry.before !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['before'],
        message: `A ${entry.action} has no before`,
      });
    }
    if (
      entry.action === 'remove' &&
      entry.after !== null &&
      !('removed' in entry.after && entry.after.removed)
    ) {
      ctx.addIssue({ code: 'custom', path: ['after'], message: 'A remove leaves the use removed' });
    }
  });
export type KnownHistoryEntry = z.infer<typeof KnownHistoryEntry>;

export const UnreadableHistoryEntry = z.object({
  ...entryFields,
  useKind: z.string(),
  action: z.string(),
  actor: z.string(),
  actorSource: z.string(),
  before: z.null(),
  after: z.null(),
  canUndo: z.literal(false),
  unreadable: z.literal(true),
});
export type UnreadableHistoryEntry = z.infer<typeof UnreadableHistoryEntry>;

export const HistoryEntry = z.union([KnownHistoryEntry, UnreadableHistoryEntry]);
export type HistoryEntry = z.infer<typeof HistoryEntry>;

export const ListHistoryResponse = z.object({ items: z.array(HistoryEntry) });
export type ListHistoryResponse = z.infer<typeof ListHistoryResponse>;

export const UndoResponse = z.object({ entry: HistoryEntry, use: Use });
export type UndoResponse = z.infer<typeof UndoResponse>;

export const UndoHomeSettingsResponse = z.object({ entry: HistoryEntry, settings: HomeSettings });
export type UndoHomeSettingsResponse = z.infer<typeof UndoHomeSettingsResponse>;

export const UndoHistoryEntryResponse = z.union([UndoResponse, UndoHomeSettingsResponse]);
export type UndoHistoryEntryResponse = z.infer<typeof UndoHistoryEntryResponse>;

const DEG = 180 / Math.PI;

const formatValue = (type: ListedType | undefined, key: string, value: string | number) => {
  const spec = type?.params[key];
  if (spec?.type === 'length' && typeof value === 'number') return formatCm(value);
  if ((spec?.type === 'fraction' || spec?.type === 'factor') && typeof value === 'number')
    return formatPercent(value);
  if (spec?.type === 'angle' && typeof value === 'number') return formatDegrees(value);
  if (spec?.type === 'choice')
    return spec.options.find((o) => o.value === value)?.label ?? String(value);
  if (typeof value === 'string') return value.toLowerCase();
  return String(value);
};

const paramValue = (type: ListedType | undefined, params: ParamValues, key: string) =>
  params[key] ?? type?.params[key]?.default;

export function describeChanges(
  type: ListedType | undefined,
  before: StoredUseState | null,
  after: StoredUseState | null,
  names: { roomName?: string | undefined; levelName?: string | undefined } = {},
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
