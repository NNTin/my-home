import type { HomeId } from '@my-home/shared';
import { readFile } from 'node:fs/promises';
import {
  canonicalSeed,
  describeGeometryIssue,
  describeIssues,
  formatIssues,
  HomeSeed,
  normalizeSeed,
  modelUses,
  roomAt,
  SEED_ACTOR_NAME,
  SEED_SCHEMA_VERSION,
  seedGeometryIssues,
  seedIssues,
  type HomeModel,
  type SeedNote,
  type SeedChanges,
  type SeedNoteChanges,
  type SeedPlacement,
  type SeedSyncReport,
  type UseState,
} from '@my-home/shared';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { atomically, insertIfAbsent, lockRows, writeLocked, type Change } from '../write';
import type { Db } from './types';
import { recordHistory, sameJson, type HistoryActor, type Tx } from './history';
import { overrideState } from './opening-overrides';
import { placementState } from './placements';
import {
  imports,
  issuedIds,
  notes,
  openingOverrides,
  placements,
  type NoteRow,
  type PlacementRow,
} from './userdata-schema';
import { codeOf, messageOf } from '../core/errors';

const LAYOUTS_SOURCE = 'layouts';

export const SEED_ACTOR: HistoryActor = {
  actor: 'system',
  source: 'default',
  username: SEED_ACTOR_NAME,
};

export const seedFileOf = (homeFile: string) => homeFile.replace(/\.json$/, '.seed.json');

export const isSeedFile = (name: string) => name.endsWith('.seed.json');

export async function readSeedFile(file: string, model: HomeModel): Promise<HomeSeed | undefined> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (err) {
    if (codeOf(err) === 'ENOENT') return undefined;
    throw new Error(`Cannot read seed file ${file}: ${messageOf(err)}`, { cause: err });
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new Error(`Cannot read seed file ${file}: ${messageOf(err)}`, { cause: err });
  }
  const parsed = HomeSeed.safeParse(json);
  if (!parsed.success) {
    throw new Error(`Invalid seed file ${file}:\n${describeIssues(formatIssues(parsed.error))}`);
  }
  const issues = seedIssues(parsed.data, model);
  if (issues.length > 0) throw new Error(`Invalid seed file ${file}:\n${describeIssues(issues)}`);
  return normalizeSeed(parsed.data);
}

const toSeedNote = (row: NoteRow): SeedNote => ({
  id: row.id,
  subject: { kind: row.subjectKind as SeedNote['subject']['kind'], id: row.subjectId },
  body: row.body,
  createdBy: row.createdBy as SeedNote['createdBy'],
  updatedBy: row.updatedBy as SeedNote['updatedBy'],
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const noteScope = (model: HomeModel, placementIds: Iterable<string>) =>
  new Set([...modelUses(model).map((u) => u.id), ...placementIds]);

export async function exportSeed(db: Db | Tx, model: HomeModel): Promise<HomeSeed> {
  const homeId = model.id;
  const placed = await db
    .select()
    .from(placements)
    .where(and(eq(placements.homeId, homeId), isNull(placements.removedAt)))
    .orderBy(asc(placements.id));
  const overrides = await db
    .select()
    .from(openingOverrides)
    .where(eq(openingOverrides.homeId, homeId))
    .orderBy(asc(openingOverrides.useId));
  const useNotes = await db
    .select()
    .from(notes)
    .where(and(eq(notes.homeId, homeId), isNull(notes.deletedAt)));
  const typeNotes = await db
    .select()
    .from(notes)
    .where(and(isNull(notes.homeId), isNull(notes.deletedAt)));
  const inScope = noteScope(
    model,
    placed.map((p) => p.id),
  );
  return canonicalSeed({
    schemaVersion: SEED_SCHEMA_VERSION,
    homeId,
    placements: placed.map((p) => ({
      id: p.id,
      typeId: p.typeId,
      name: p.name,
      levelId: p.levelId,
      position: { x: p.x, z: p.z },
      rotationY: p.rotationY,
      mounting: p.mounting,
      elevation: p.elevation,
      params: p.params,
    })),
    openingOverrides: overrides
      .filter((o) => Object.keys(o.params).length > 0)
      .map((o) => ({ useId: o.useId, typeId: o.typeId, params: o.params })),
    notes: [
      ...useNotes.filter((n) => n.subjectKind === 'use' && inScope.has(n.subjectId)),
      ...typeNotes,
    ].map(toSeedNote),
  });
}

export type NoteChanges = SeedNoteChanges;

const noteChanges = (): NoteChanges => ({ created: [], updated: [], deleted: [] });

export const seedChangeCount = (c: SeedChanges | NoteChanges): number =>
  'homeId' in c
    ? Object.values(c.placements).flat().length +
      Object.values(c.openingOverrides).flat().length +
      seedChangeCount(c.notes)
    : c.created.length + c.updated.length + c.deleted.length;

const seedState = (model: HomeModel, p: SeedPlacement): UseState => ({
  name: p.name,
  params: p.params,
  levelId: p.levelId,
  roomId: roomAt(model, p.levelId, p.position)?.id ?? null,
  position: { x: p.position.x, z: p.position.z },
  rotationY: p.rotationY,
  mounting: p.mounting ?? 'floor',
  elevation: p.elevation ?? 0,
  removed: false,
});

async function syncPlacements(
  tx: Tx,
  model: HomeModel,
  seed: HomeSeed,
  actor: HistoryActor,
  changes: SeedChanges['placements'],
) {
  const homeId = model.id;
  const now = new Date();
  const rows = await lockRows(tx, placements, eq(placements.homeId, homeId));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const write = (
    id: string,
    current: PlacementRow | undefined,
    change: Change<typeof placements>,
    action: 'create' | 'update' | 'restore' | 'remove',
  ) =>
    writeLocked(tx, {
      table: placements,
      row: and(eq(placements.homeId, homeId), eq(placements.id, id))!,
      words: { is: 'the use is', was: 'the use was' },
      current,
      change,
      at: now,
      record: (t, before, after) =>
        recordHistory(t, {
          homeId,
          useId: id,
          useKind: 'placement',
          action,
          actor,
          before: before ? placementState(before) : null,
          after: placementState(after),
        }),
    });
  const wanted = new Set(seed.placements.map((p) => p.id));

  if (seed.placements.length > 0) {
    await insertIfAbsent(
      tx,
      issuedIds,
      seed.placements.map((p) => ({ homeId, id: p.id })),
    );
  }

  for (const p of seed.placements) {
    const target = seedState(model, p);
    const values = {
      typeId: p.typeId,
      name: p.name,
      levelId: p.levelId,
      roomId: target.roomId ?? null,
      x: p.position.x,
      z: p.position.z,
      rotationY: p.rotationY,
      mounting: target.mounting ?? 'floor',
      elevation: target.elevation ?? 0,
      params: p.params,
    };
    const row = byId.get(p.id);
    if (!row) {
      await write(p.id, undefined, { insert: { homeId, id: p.id, ...values } }, 'create');
      changes.created.push(p.id);
      continue;
    }
    if (row.typeId === p.typeId && sameJson(placementState(row), target)) continue;
    const restored = row.removedAt !== null;
    await write(
      p.id,
      row,
      { set: { ...values, removedAt: null } },
      restored ? 'restore' : 'update',
    );
    (restored ? changes.restored : changes.updated).push(p.id);
  }

  for (const row of rows) {
    if (wanted.has(row.id) || row.removedAt !== null) continue;
    await write(row.id, row, { set: { removedAt: now } }, 'remove');
    changes.removed.push(row.id);
  }
}

async function syncOverrides(
  tx: Tx,
  homeId: HomeId,
  seed: HomeSeed,
  actor: HistoryActor,
  changes: SeedChanges['openingOverrides'],
) {
  const rows = await lockRows(tx, openingOverrides, eq(openingOverrides.homeId, homeId));
  const byId = new Map(rows.map((r) => [r.useId, r]));
  const wanted = new Set(seed.openingOverrides.map((o) => o.useId));
  const now = new Date();
  const write = (useId: string, typeId: string, params: Record<string, string | number>) => {
    const row = byId.get(useId);
    return writeLocked(tx, {
      table: openingOverrides,
      row: and(eq(openingOverrides.homeId, homeId), eq(openingOverrides.useId, useId))!,
      words: { is: 'the override is', was: 'the override was' },
      current: row,
      change: row ? { set: { typeId, params } } : { insert: { homeId, useId, typeId, params } },
      at: now,
      record: (t, before, after) =>
        recordHistory(t, {
          homeId,
          useId,
          useKind: 'opening',
          action: 'update',
          actor,
          before: overrideState(before),
          after: overrideState(after),
        }),
    });
  };
  for (const o of seed.openingOverrides) {
    const row = byId.get(o.useId);
    if (row && row.typeId === o.typeId && sameJson(row.params, o.params)) continue;
    await write(o.useId, o.typeId, o.params);
    changes.set.push(o.useId);
  }
  for (const row of rows) {
    if (wanted.has(row.useId) || Object.keys(row.params).length === 0) continue;
    await write(row.useId, row.typeId, {});
    changes.cleared.push(row.useId);
  }
}

async function syncNotes(
  tx: Tx,
  homeId: HomeId | null,
  wanted: SeedNote[],
  actor: HistoryActor,
  changes: NoteChanges,
  scope?: Set<string>,
) {
  const ids = new Set(wanted.map((n) => n.id));
  const now = new Date();
  for (const n of wanted) {
    const values = {
      homeId,
      subjectKind: n.subject.kind,
      subjectId: n.subject.id,
      body: n.body,
      createdBy: n.createdBy,
      updatedBy: n.updatedBy,
      createdAt: new Date(n.createdAt),
      updatedAt: new Date(n.updatedAt),
      deletedAt: null,
    };
    const [row] = await lockRows(tx, notes, eq(notes.id, n.id));
    if (!row) {
      await tx.insert(notes).values({ id: n.id, ...values });
      changes.created.push(n.id);
      continue;
    }
    const same =
      row.homeId === homeId &&
      row.deletedAt === null &&
      sameJson(toSeedNote(row), {
        ...n,
        createdAt: values.createdAt.toISOString(),
        updatedAt: values.updatedAt.toISOString(),
      });
    if (same) continue;
    await tx.update(notes).set(values).where(eq(notes.id, n.id));
    changes.updated.push(n.id);
  }
  const active = await lockRows(
    tx,
    notes,
    and(homeId === null ? isNull(notes.homeId) : eq(notes.homeId, homeId), isNull(notes.deletedAt)),
  );
  for (const { id, subjectKind, subjectId } of active) {
    if (ids.has(id)) continue;
    if (scope && (subjectKind !== 'use' || !scope.has(subjectId))) continue;
    await tx.update(notes).set({ deletedAt: now, updatedBy: actor.actor }).where(eq(notes.id, id));
    changes.deleted.push(id);
  }
}

export interface SeedInput {
  model: HomeModel;
  seed: HomeSeed;
}

export async function syncSeeds(
  db: Db,
  inputs: SeedInput[],
  actor: HistoryActor = SEED_ACTOR,
): Promise<SeedSyncReport> {
  const typeNotes = new Map<string, SeedNote>();
  for (const { seed } of inputs) {
    for (const note of seed.notes) {
      if (note.subject.kind !== 'type') continue;
      const other = typeNotes.get(note.id);
      if (other && !sameJson(other, note)) {
        throw new Error(`Type note "${note.id}" differs between two seeds`);
      }
      typeNotes.set(note.id, note);
    }
  }
  return atomically(db, async (tx) => {
    const report: SeedSyncReport = { homes: [], typeNotes: noteChanges() };
    for (const { model, seed } of inputs) {
      if (seed.homeId !== model.id) {
        throw new Error(`The seed of home "${seed.homeId}" was given for "${model.id}"`);
      }
      const changes: SeedChanges = {
        homeId: model.id,
        placements: { created: [], updated: [], restored: [], removed: [] },
        openingOverrides: { set: [], cleared: [] },
        notes: noteChanges(),
      };
      await syncPlacements(tx, model, seed, actor, changes.placements);
      await syncOverrides(tx, model.id, seed, actor, changes.openingOverrides);
      const useNotes = seed.notes.filter((n) => n.subject.kind === 'use');
      const scope = noteScope(
        model,
        seed.placements.map((p) => p.id),
      );
      await syncNotes(tx, model.id, useNotes, actor, changes.notes, scope);
      await insertIfAbsent(tx, imports, {
        homeId: model.id,
        source: LAYOUTS_SOURCE,
        detail: { status: 'skipped', reason: 'seeded from git' },
      });
      const geometry = seedGeometryIssues(seed, model);
      if (geometry.length > 0) changes.geometry = geometry;
      report.homes.push(changes);
    }
    if (inputs.length > 0) {
      await syncNotes(tx, null, [...typeNotes.values()], actor, report.typeNotes);
    }
    return report;
  });
}

export const describeSeedGeometry = (report: SeedSyncReport): string[] =>
  report.homes.flatMap((c) =>
    (c.geometry ?? []).map(
      (issue) =>
        `release: home "${c.homeId}" seed geometry ${issue.severity} (reported, not refused): ${describeGeometryIssue(issue)}`,
    ),
  );

export function describeSeedSync(report: SeedSyncReport): string[] {
  const list = (label: string, ids: string[]) =>
    ids.length > 0 ? [`${label} ${ids.length} (${ids.join(', ')})`] : [];
  const lines = report.homes.map((c) => {
    if (seedChangeCount(c) === 0) return `release: home "${c.homeId}" seed unchanged`;
    const parts = [
      ...list('placements created', c.placements.created),
      ...list('updated', c.placements.updated),
      ...list('restored', c.placements.restored),
      ...list('moved to the trash', c.placements.removed),
      ...list('overrides set', c.openingOverrides.set),
      ...list('overrides cleared', c.openingOverrides.cleared),
      ...list('notes created', c.notes.created),
      ...list('notes updated', c.notes.updated),
      ...list('notes deleted', c.notes.deleted),
    ];
    return `release: home "${c.homeId}" seed applied: ${parts.join('; ')}`;
  });
  if (seedChangeCount(report.typeNotes) > 0) {
    const t = report.typeNotes;
    const parts = [
      ...list('created', t.created),
      ...list('updated', t.updated),
      ...list('deleted', t.deleted),
    ];
    lines.push(`release: type notes from the seed: ${parts.join('; ')}`);
  }
  return lines;
}
