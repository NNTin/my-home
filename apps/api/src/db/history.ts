import type { HomeId } from '@my-home/shared';
import { randomUUID } from 'node:crypto';
import {
  Actor,
  ActorSource,
  describeChanges,
  HistoryAction,
  KnownHistoryEntry,
  parseUseState,
  UnreadableHistoryEntry,
  UseStates,
  type CatalogType,
  type StateOf,
  type StoredUseState,
  type UseKind,
} from '@my-home/shared';
import { listed } from '@my-home/shared/catalog-listing';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { ResolvedActor } from '../core/actor';
import { readTolerant } from '../write';
import type { Db } from './types';
import { history, type HistoryRow } from './userdata-schema';

export type HistoryActor =
  ResolvedActor | { actor: 'system'; source: 'default'; username: string | null };

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export interface RecordInput<K extends UseKind> {
  homeId: HomeId;
  useId: string;
  useKind: K;
  action: HistoryAction;
  actor: HistoryActor;
  before: StateOf<K> | null;
  after: StateOf<K> | null;
  undoesId?: string | null;
}

export async function recordHistory<K extends UseKind>(
  tx: Tx | Db,
  input: RecordInput<K>,
): Promise<HistoryRow> {
  const before: StoredUseState | null = input.before;
  const after: StoredUseState | null = input.after;
  const [row] = await tx
    .insert(history)
    .values({
      id: randomUUID(),
      homeId: input.homeId,
      useId: input.useId,
      useKind: input.useKind,
      action: input.action,
      actor: input.actor.actor,
      actorSource: input.actor.source,
      actorName: input.actor.username,
      before,
      after,
      undoesId: input.undoesId ?? null,
    })
    .returning();
  if (!row) throw new Error('the history row was not written');
  return row;
}

const rowFields = {
  id: z.string(),
  seq: z.number(),
  homeId: z.string(),
  useId: z.string(),
  action: HistoryAction,
  actor: Actor,
  actorSource: ActorSource,
  actorName: z.string().nullable(),
  at: z.date(),
  undoesId: z.string().nullable(),
};

const rowOf = <K extends UseKind>(kind: K) =>
  z.object({
    ...rowFields,
    useKind: z.literal(kind),
    before: UseStates[kind].nullable(),
    after: UseStates[kind].nullable(),
  });

const KnownHistoryRow = z.discriminatedUnion('useKind', [
  rowOf('placement'),
  rowOf('opening'),
  rowOf('home'),
]);

type RowFields = z.infer<z.ZodObject<typeof rowFields>>;

export type KnownRow<K extends UseKind> = RowFields & {
  useKind: K;
  before: StateOf<K> | null;
  after: StateOf<K> | null;
};

export interface UnreadableRow {
  id: string;
  seq: number;
  homeId: string;
  useId: string;
  useKind: string;
  action: string;
  actor: string;
  actorSource: string;
  actorName: string | null;
  at: Date;
  undoesId: string | null;
}

export type ReadRow = { known: KnownRow<UseKind> } | { unreadable: UnreadableRow };

const text = (value: unknown): string => (typeof value === 'string' ? value : String(value));
const maybeText = (value: unknown): string | null => (value === null ? null : text(value));

const unreadableOf = (raw: Record<string, unknown>): UnreadableRow => ({
  id: text(raw.id),
  seq: Number(raw.seq),
  homeId: text(raw.homeId),
  useId: text(raw.useId),
  useKind: text(raw.useKind),
  action: text(raw.action),
  actor: text(raw.actor),
  actorSource: text(raw.actorSource),
  actorName: maybeText(raw.actorName),
  at: raw.at instanceof Date ? raw.at : new Date(text(raw.at)),
  undoesId: maybeText(raw.undoesId),
});

export function readRow(raw: Record<string, unknown>): ReadRow {
  const parsed = KnownHistoryRow.safeParse(raw);
  return parsed.success ? { known: parsed.data } : { unreadable: unreadableOf(raw) };
}

export async function readHistory(db: Db | Tx, where: ReturnType<typeof and>): Promise<ReadRow[]> {
  const { readable, unreadable } = await readTolerant(db, history, where);
  const rows = [...readable.map((row) => readRow(row)), ...unreadable.map((raw) => readRow(raw))];
  const seqOf = (row: ReadRow) => ('known' in row ? row.known.seq : row.unreadable.seq);
  return rows.sort((a, b) => seqOf(b) - seqOf(a));
}

export const listHistoryRows = (db: Db | Tx, homeId: HomeId, useId: string) =>
  readHistory(db, and(eq(history.homeId, homeId), eq(history.useId, useId)));

const SCALAR_FIELDS = [
  'name',
  'levelId',
  'roomId',
  'position',
  'rotationY',
  'mounting',
  'elevation',
  'removed',
  'magneticDeclination',
] as const;

const read = (state: StoredUseState, field: string): unknown => {
  if (field.startsWith('params.')) return state.params[field.slice('params.'.length)];
  const scalar = SCALAR_FIELDS.find((f) => f === field);
  return scalar === undefined ? undefined : state[scalar];
};

const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );

export const sameJson = (a: unknown, b: unknown) => canonical(a) === canonical(b);

export function changedFields(before: StoredUseState, after: StoredUseState): string[] {
  const fields: string[] = SCALAR_FIELDS.filter(
    (f) => after[f] !== undefined && !sameJson(before[f], after[f]),
  );
  const keys = new Set([...Object.keys(before.params), ...Object.keys(after.params)]);
  for (const key of keys) {
    if (!sameJson(before.params[key], after.params[key])) fields.push(`params.${key}`);
  }
  return fields;
}

export interface UndoPlan<K extends UseKind> {
  fields: string[];
  conflicts: string[];
  target: StateOf<K>;
}

export function undoPlan<K extends UseKind>(
  kind: K,
  entry: { before: StateOf<K> | null; after: StateOf<K> | null },
  current: StateOf<K>,
): UndoPlan<K> {
  const after: StoredUseState | null = entry.after;
  const recorded: StoredUseState | null = entry.before;
  const before = recorded ?? (after ? { ...after, removed: true } : null);
  if (!before || !after) return { fields: [], conflicts: [], target: current };
  const now: StoredUseState = current;
  const fields = changedFields(before, after);
  const conflicts = fields.filter((f) => !sameJson(read(now, f), read(after, f)));
  const params = { ...now.params };
  const scalars: Record<string, unknown> = {};
  for (const field of fields) {
    const value = read(before, field);
    if (!field.startsWith('params.')) scalars[field] = value;
    else {
      const key = field.slice('params.'.length);
      if (typeof value === 'string' || typeof value === 'number') params[key] = value;
      else delete params[key];
    }
  }
  const target = parseUseState[kind]({ ...now, ...scalars, params });
  return { fields, conflicts, target };
}

export const conflictText = (field: string) =>
  `${field.replace(/^params\./, '')} changed again later: undo the later change first`;

export interface EntryContext<K extends UseKind> {
  type: CatalogType | undefined;
  kind: K | undefined;
  current: StateOf<K> | undefined;
  undoneById: string | null;
  roomName?: (roomId: string) => string | undefined;
  levelName?: (levelId: string) => string | undefined;
}

export function toHistoryEntry<K extends UseKind>(
  row: KnownRow<K>,
  ctx: EntryContext<K>,
): KnownHistoryEntry {
  const plan =
    ctx.current !== undefined && ctx.kind === row.useKind
      ? undoPlan(row.useKind, row, ctx.current)
      : undefined;
  const before: StoredUseState | null = row.before;
  const after: StoredUseState | null = row.after;
  return KnownHistoryEntry.parse({
    id: row.id,
    homeId: row.homeId,
    useId: row.useId,
    useKind: row.useKind,
    action: row.action,
    actor: row.actor,
    actorSource: row.actorSource,
    actorName: row.actorName,
    at: row.at.toISOString(),
    before,
    after,
    changes: describeChanges(ctx.type && listed(ctx.type), before, after, {
      ...(after?.roomId && { roomName: ctx.roomName?.(after.roomId) }),
      ...(after?.levelId && { levelName: ctx.levelName?.(after.levelId) }),
    }),
    undoesId: row.undoesId,
    undoneById: ctx.undoneById,
    canUndo:
      ctx.undoneById === null &&
      plan !== undefined &&
      plan.fields.length > 0 &&
      plan.conflicts.length === 0,
  });
}

export const UNREADABLE_CHANGE = 'a change this version cannot read (a newer version wrote it)';

export const toUnreadableEntry = (
  row: UnreadableRow,
  undoneById: string | null,
): UnreadableHistoryEntry =>
  UnreadableHistoryEntry.parse({
    id: row.id,
    homeId: row.homeId,
    useId: row.useId,
    useKind: row.useKind,
    action: row.action,
    actor: row.actor,
    actorSource: row.actorSource,
    actorName: row.actorName,
    at: row.at.toISOString(),
    before: null,
    after: null,
    changes: [{ field: 'unreadable', text: UNREADABLE_CHANGE }],
    undoesId: row.undoesId,
    undoneById,
    canUndo: false,
    unreadable: true,
  });
