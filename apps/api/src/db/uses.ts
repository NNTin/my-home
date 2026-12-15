import { type HomeId, PlacementId, UseId } from '@my-home/shared';
import {
  catalog,
  effectiveParams,
  furnitureFitIssues,
  heightFitIssues,
  HomeModel,
  mountIssues,
  modelUses,
  openingFitIssues,
  outdoorAreaAt,
  outdoorRoomIssue,
  type HistoryEntry,
  type HomeSettings,
  type ListUsesQuery,
  type ModelUse,
  type Use,
} from '@my-home/shared';
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import type { Db } from './types';
import {
  listHistoryRows,
  readHistory,
  toHistoryEntry,
  toUnreadableEntry,
  type HistoryActor,
} from './history';
import { conflict, notFound } from '../core/errors';
import { atomically } from '../write';
import { undoKnown, useRowsOf } from './undo';
import { homeSettingsStore } from './home-settings';
import { homeStore } from './homes';
import { openingOverrideStore, overrideState } from './opening-overrides';
import { placementState } from './placement-state';
import { placementStore } from './placements';
import { homes } from './schema';
import {
  history,
  openingOverrides,
  placements,
  type OpeningOverrideRow,
  type PlacementRow,
} from './userdata-schema';

const iso = (date: Date | null) => (date ? date.toISOString() : null);

function whereOf(model: HomeModel, use: ModelUse): string {
  const level = model.levels.find((l) => l.id === use.levelId);
  switch (use.placement) {
    case 'wall': {
      const rooms = use.roomIds.map((id) => model.rooms.find((r) => r.id === id)?.name ?? id);
      return [level?.name ?? use.levelId ?? '', ...rooms].filter((s) => s !== '').join(' · ');
    }
    case 'roof':
      return `${level?.name ?? use.levelId} · roof`;
    case 'outbuilding':
      return (
        model.outbuildings?.find((b) => b.openings?.some((o) => o.id === use.id))?.name ??
        'Outbuilding'
      );
    case 'fence':
      return 'Outside';
  }
}

const ignoredProblem = (ignored: string[]) =>
  ignored.length > 0 ? [`ignored: ${ignored.join(', ')}`] : [];

const withStatus = (use: Omit<Use, 'status'>): Use => ({
  ...use,
  status: use.problems.length > 0 ? 'needs-attention' : 'ok',
});

function gitUse(homeId: HomeId, model: HomeModel, use: ModelUse, o?: OpeningOverrideRow): Use {
  const type = catalog.get(use.typeId);
  if (!type) throw new Error(`the catalogue has no type "${use.typeId}"`);
  const { values, ignored } = effectiveParams(type, o?.params);
  const problems: string[] = [];
  if (o && o.typeId !== use.typeId) problems.push(`type changed from ${o.typeId}`);
  problems.push(...ignoredProblem(ignored));
  if (use.hole) problems.push(...openingFitIssues(type, values, use.hole));
  return withStatus({
    id: use.id,
    homeId,
    typeId: use.typeId,
    kind: type.kind,
    source: 'git',
    name: use.name,
    levelId: use.levelId,
    roomIds: use.roomIds,
    where: whereOf(model, use),
    overrides: o?.params ?? {},
    effective: values,
    version: o?.version ?? 0,
    problems,
    updatedAt: iso(o?.updatedAt ?? null),
    removedAt: null,
  });
}

function orphanOverride(homeId: HomeId, o: OpeningOverrideRow): Use {
  const type = catalog.get(o.typeId);
  return withStatus({
    id: UseId.parse(o.useId),
    homeId,
    typeId: o.typeId,
    kind: type?.kind ?? 'openings',
    source: 'git',
    name: o.useId,
    levelId: null,
    roomIds: [],
    where: 'not in the home model',
    overrides: o.params,
    effective: type ? effectiveParams(type, o.params).values : o.params,
    version: o.version,
    problems: ['not in the home model any more'],
    updatedAt: iso(o.updatedAt),
    removedAt: null,
  });
}

function placementUse(model: HomeModel, p: PlacementRow): Use {
  const type = catalog.get(p.typeId);
  const level = model.levels.find((l) => l.id === p.levelId);
  const room =
    p.roomId === null
      ? undefined
      : model.rooms.find((r) => r.id === p.roomId && r.levelId === p.levelId);
  const problems: string[] = [];
  if (!type) problems.push(`type "${p.typeId}" is not in the catalogue`);
  if (!level) problems.push(`level "${p.levelId}" is not in the home model`);
  if (p.roomId !== null && !room) problems.push(`room "${p.roomId}" is not in the home model`);
  const effective = type ? effectiveParams(type, p.params) : { values: p.params, ignored: [] };
  problems.push(...ignoredProblem(effective.ignored));
  if (type && room) {
    problems.push(
      ...furnitureFitIssues(
        type,
        effective.values,
        { x: p.x, z: p.z, rotationY: p.rotationY },
        room,
      ),
    );
  }
  if (type && level) {
    const at = { levelId: p.levelId, x: p.x, z: p.z, rotationY: p.rotationY };
    problems.push(...mountIssues(model, effective.values, at, p.mounting, p.roomId));
    problems.push(...heightFitIssues(model, type, effective.values, at, p.mounting, p.elevation));
    const inRoom = outdoorRoomIssue(model, type, p.levelId, p);
    if (inRoom) problems.push(inRoom);
  }
  return withStatus({
    id: UseId.parse(p.id),
    homeId: p.homeId,
    typeId: p.typeId,
    kind: type?.kind ?? 'furniture',
    source: 'db',
    name: p.name,
    levelId: p.levelId,
    roomIds: p.roomId === null ? [] : [p.roomId],
    where: [
      level?.name ?? p.levelId,
      room?.name ?? (p.roomId === null ? outdoorAreaAt(model, p.x, p.z)?.name : undefined),
    ]
      .filter(Boolean)
      .join(' · '),
    overrides: p.params,
    effective: effective.values,
    version: p.version,
    problems,
    updatedAt: iso(p.updatedAt),
    removedAt: iso(p.removedAt),
  });
}

export function useStore(db: Db, options: { retentionDays: number }) {
  const homeRows = homeStore(db);
  const placementRows = placementStore(db, options);
  const overrideRows = openingOverrideStore(db);
  const settingsRows = homeSettingsStore(db);

  const model = async (homeId: HomeId) => {
    const found = await homeRows.get(homeId);
    if (!found) throw notFound('Home', homeId);
    return found;
  };

  const uses = async (homeId: HomeId, m: HomeModel): Promise<Use[]> => {
    const overrides = await db
      .select()
      .from(openingOverrides)
      .where(eq(openingOverrides.homeId, homeId));
    const active = await db
      .select()
      .from(placements)
      .where(and(eq(placements.homeId, homeId), isNull(placements.removedAt)));
    const byUse = new Map(overrides.map((o) => [o.useId, o]));
    const git = modelUses(m);
    const inModel = new Set<string>(git.map((u) => u.id));
    active.sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
    );
    return [
      ...git.map((u) => gitUse(homeId, m, u, byUse.get(u.id))),
      ...overrides.filter((o) => !inModel.has(o.useId)).map((o) => orphanOverride(homeId, o)),
      ...active.map((p) => placementUse(m, p)),
    ];
  };

  const useOf = async (homeId: HomeId, m: HomeModel, useId: string): Promise<Use | undefined> => {
    const placementId = PlacementId.safeParse(useId);
    const [p] = placementId.success
      ? await db
          .select()
          .from(placements)
          .where(and(eq(placements.homeId, homeId), eq(placements.id, placementId.data)))
      : [];
    if (p) return placementUse(m, p);
    return (await uses(homeId, m)).find((u) => u.id === useId);
  };

  const subject = async (homeId: HomeId, m: HomeModel, useId: string) => {
    if (useId === homeId) {
      return { kind: 'home' as const, typeId: undefined, state: await settingsRows.state(homeId) };
    }
    const placementId = PlacementId.safeParse(useId);
    const [p] = placementId.success
      ? await db
          .select()
          .from(placements)
          .where(and(eq(placements.homeId, homeId), eq(placements.id, placementId.data)))
      : [];
    if (p)
      return { kind: 'placement' as const, id: p.id, typeId: p.typeId, state: placementState(p) };
    const [o] = await db
      .select()
      .from(openingOverrides)
      .where(and(eq(openingOverrides.homeId, homeId), eq(openingOverrides.useId, useId)));
    const typeId = modelUses(m).find((u) => u.id === useId)?.typeId ?? o?.typeId;
    if (typeId === undefined) return undefined;
    return {
      kind: 'opening' as const,
      typeId,
      state: overrideState(o),
    };
  };

  const names = (m: HomeModel) => ({
    roomName: (id: string) => m.rooms.find((r) => r.id === id)?.name,
    levelName: (id: string) => m.levels.find((l) => l.id === id)?.name,
  });

  const entries = async (homeId: HomeId, m: HomeModel, useId: string): Promise<HistoryEntry[]> => {
    const s = await subject(homeId, m, useId);
    if (!s) throw notFound('Use', useId);
    const read = await listHistoryRows(db, homeId, useId);
    const rows = read.map((r) => ('known' in r ? r.known : r.unreadable));
    const undoneBy = new Map(
      rows.flatMap((r) => (r.undoesId === null ? [] : [[r.undoesId, r.id] as const])),
    );
    const type = s.typeId === undefined ? undefined : catalog.get(s.typeId);
    return read.map((r) =>
      'known' in r
        ? toHistoryEntry(r.known, {
            type,
            kind: s.kind,
            current: s.state,
            undoneById: undoneBy.get(r.known.id) ?? null,
            ...names(m),
          })
        : toUnreadableEntry(r.unreadable, undoneBy.get(r.unreadable.id) ?? null),
    );
  };

  const useRows = useRowsOf(placementRows, overrideRows, settingsRows);

  const versionOf = async (homeId: HomeId, m: HomeModel, useId: string) => {
    const now = await subject(homeId, m, useId);
    const [row] =
      now?.kind === 'home'
        ? [await settingsRows.find(homeId)]
        : now?.kind === 'placement'
          ? await db
              .select({ version: placements.version })
              .from(placements)
              .where(and(eq(placements.homeId, homeId), eq(placements.id, now.id)))
          : await db
              .select({ version: openingOverrides.version })
              .from(openingOverrides)
              .where(and(eq(openingOverrides.homeId, homeId), eq(openingOverrides.useId, useId)));
    return row?.version ?? 0;
  };

  return {
    async list(homeId: HomeId, query: ListUsesQuery): Promise<Use[]> {
      const all = await uses(homeId, await model(homeId));
      return all.filter(
        (u) =>
          (query.typeId === undefined || u.typeId === query.typeId) &&
          (query.status === undefined || u.status === query.status),
      );
    },

    async history(homeId: HomeId, useId: string): Promise<HistoryEntry[]> {
      return entries(homeId, await model(homeId), useId);
    },

    async undo(
      homeId: HomeId,
      useId: string,
      entryId: string,
      actor: HistoryActor,
    ): Promise<
      { entry: HistoryEntry; use: Use } | { entry: HistoryEntry; settings: HomeSettings }
    > {
      const m = await model(homeId);
      const [read] = await readHistory(
        db,
        and(eq(history.id, entryId), eq(history.homeId, homeId), eq(history.useId, useId)),
      );
      if (!read) throw notFound('History entry', entryId);
      if ('unreadable' in read) {
        throw conflict('A newer version wrote this change: it cannot be undone here', {
          currentVersion: await versionOf(homeId, m, useId),
          conflicts: ['unreadable'],
        });
      }
      const entry = read.known;
      let undoId: string;
      try {
        undoId = await atomically(db, (tx) => undoKnown(useRows, tx, homeId, useId, entry, actor));
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw conflict('This change was already undone', {
            currentVersion: await versionOf(homeId, m, useId),
            conflicts: ['already undone'],
          });
        }
        throw err;
      }
      const all = await entries(homeId, m, useId);
      const done = all.find((e) => e.id === undoId);
      if (!done) throw new Error('the undo was recorded but is not listed');
      if (entry.useKind === 'home') {
        return { entry: done, settings: await settingsRows.find(homeId) };
      }
      const use = await useOf(homeId, m, useId);
      if (!use) throw notFound('Use', useId);
      return { entry: done, use };
    },

    async usage(): Promise<Record<string, number>> {
      const counts: Record<string, number> = Object.fromEntries(
        catalog.types.map((t) => [t.id, 0]),
      );
      for (const row of await db.select({ model: sql<unknown>`${homes.model}` }).from(homes)) {
        const parsed = HomeModel.safeParse(row.model);
        if (!parsed.success) continue;
        for (const use of modelUses(parsed.data))
          counts[use.typeId] = (counts[use.typeId] ?? 0) + 1;
      }
      const placed = await db
        .select({ typeId: placements.typeId, n: count() })
        .from(placements)
        .where(isNull(placements.removedAt))
        .groupBy(placements.typeId);
      for (const { typeId, n } of placed) counts[typeId] = (counts[typeId] ?? 0) + n;
      return counts;
    },

    useOf: async (homeId: HomeId, useId: string) => useOf(homeId, await model(homeId), useId),
  };
}
export type UseStore = ReturnType<typeof useStore>;

function isUniqueViolation(err: unknown): boolean {
  for (let e: unknown = err; e && typeof e === 'object'; e = 'cause' in e ? e.cause : undefined) {
    if ('code' in e && e.code === '23505') return true;
  }
  return false;
}
