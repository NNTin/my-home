import { z } from 'zod';
import { basicOverridesSchema, catalog, isPlacedKind, ParamValues, TypeId } from '../catalog';
import { mountingIssue, outdoorRoomIssue } from './mounting';
import { openingFitIssues } from './fit';
import { effectiveParams } from '../catalog/effective';
import { modelUses, type ModelUse } from './uses';
import { HomeId, type HomeModel, Id, LevelId, PlacementId } from './home-model';
import { createGeometryCheck, type GeometryIssue } from './placement-check';
import { Subject, subjectTypeName } from './subjects';
import { Actor, Elevation, MAX_NOTE_LENGTH, PlacementMounting, PlanPosition } from './userdata';

export const SEED_SCHEMA_VERSION = 1;

export const SEED_ACTOR_NAME = 'seed';

export const isSeedChange = (entry: { actor: string; actorName: string | null }) =>
  entry.actor === 'system' &&
  (entry.actorName === SEED_ACTOR_NAME ||
    !!entry.actorName?.startsWith(`${SEED_ACTOR_NAME} import`));

const Timestamp = z.iso.datetime({ offset: true });

export const SeedPlacement = z.strictObject({
  id: PlacementId,
  typeId: TypeId,
  name: z.string().trim().min(1).max(200),
  levelId: LevelId,
  position: PlanPosition,
  rotationY: z.number(),
  mounting: PlacementMounting.optional(),
  elevation: Elevation.optional(),
  params: ParamValues,
});
export type SeedPlacement = z.infer<typeof SeedPlacement>;

export const SeedOpeningOverride = z.strictObject({
  useId: Id,
  typeId: TypeId,
  params: ParamValues,
});
export type SeedOpeningOverride = z.infer<typeof SeedOpeningOverride>;

export const SeedNote = z.strictObject({
  id: z.uuid(),
  subject: Subject,
  body: z.string().trim().min(1).max(MAX_NOTE_LENGTH),
  createdBy: Actor,
  updatedBy: Actor,
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type SeedNote = z.infer<typeof SeedNote>;

const uniqueIn = <T>(
  list: readonly T[],
  name: 'placements' | 'openingOverrides' | 'notes',
  key: 'id' | 'useId',
  idOf: (item: T) => string,
  ctx: z.RefinementCtx,
) => {
  const first = new Map<string, number>();
  list.forEach((item, i) => {
    const id = idOf(item);
    const at = first.get(id);
    if (at === undefined) return void first.set(id, i);
    ctx.addIssue({
      code: 'custom',
      path: [name, i, key],
      message: `"${id}" is in ${name} twice: at ${name}[${at}] and ${name}[${i}]`,
    });
  });
};

export const HomeSeed = z
  .strictObject({
    schemaVersion: z.literal(SEED_SCHEMA_VERSION),
    homeId: HomeId,
    placements: z.array(SeedPlacement),
    openingOverrides: z.array(SeedOpeningOverride),
    notes: z.array(SeedNote),
  })
  .superRefine((seed, ctx) => {
    uniqueIn(seed.placements, 'placements', 'id', (p) => p.id, ctx);
    uniqueIn(seed.openingOverrides, 'openingOverrides', 'useId', (o) => o.useId, ctx);
    uniqueIn(seed.notes, 'notes', 'id', (n) => n.id, ctx);
  });
export type HomeSeed = z.infer<typeof HomeSeed>;

const byKey = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const sortedParams = (params: ParamValues): ParamValues =>
  Object.fromEntries(Object.entries(params).sort(([a], [b]) => byKey(a, b)));

const noteKey = (n: SeedNote) => `${n.subject.kind}\u0000${n.subject.id}\u0000${n.createdAt}`;

export function canonicalSeed(seed: HomeSeed): HomeSeed {
  return {
    schemaVersion: seed.schemaVersion,
    homeId: seed.homeId,
    placements: seed.placements
      .map((p) => ({
        id: p.id,
        typeId: p.typeId,
        name: p.name,
        levelId: p.levelId,
        position: { x: p.position.x, z: p.position.z },
        rotationY: p.rotationY,
        ...(p.mounting !== undefined && p.mounting !== 'floor' && { mounting: p.mounting }),
        ...(p.elevation !== undefined && p.elevation !== 0 && { elevation: p.elevation }),
        params: sortedParams(p.params),
      }))
      .sort((a, b) => byKey(a.id, b.id)),
    openingOverrides: seed.openingOverrides
      .map((o) => ({ useId: o.useId, typeId: o.typeId, params: sortedParams(o.params) }))
      .sort((a, b) => byKey(a.useId, b.useId)),
    notes: seed.notes
      .map((n) => ({
        id: n.id,
        subject: { ...n.subject },
        body: n.body,
        createdBy: n.createdBy,
        updatedBy: n.updatedBy,
        createdAt: n.createdAt,
        updatedAt: n.updatedAt,
      }))
      .sort((a, b) => byKey(noteKey(a), noteKey(b)) || byKey(a.id, b.id)),
  };
}

export const formatSeed = (seed: HomeSeed) => `${JSON.stringify(canonicalSeed(seed), null, 2)}\n`;

export function normalizeSeed(seed: HomeSeed): HomeSeed {
  const normalize = (typeId: string, params: ParamValues) => {
    const type = catalog.get(typeId);
    const parsed = type && basicOverridesSchema(type).safeParse(params);
    return parsed?.success ? parsed.data : params;
  };
  return canonicalSeed({
    ...seed,
    placements: seed.placements.map((p) => ({ ...p, params: normalize(p.typeId, p.params) })),
    openingOverrides: seed.openingOverrides
      .map((o) => ({ ...o, params: normalize(o.typeId, o.params) }))
      .filter((o) => Object.keys(o.params).length > 0),
  });
}

export const emptySeed = (homeId: HomeId): HomeSeed => ({
  schemaVersion: SEED_SCHEMA_VERSION,
  homeId,
  placements: [],
  openingOverrides: [],
  notes: [],
});

export interface SeedIssue {
  path: string;
  message: string;
}

function modelIds(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) modelIds(item, into);
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'id' && typeof v === 'string') into.add(v);
      else modelIds(v, into);
    }
  }
  return into;
}

export function seedIssues(seed: HomeSeed, model: HomeModel): SeedIssue[] {
  const issues: SeedIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, message });
  if (seed.homeId !== model.id) {
    add('homeId', `The seed is for home "${seed.homeId}", the home file is "${model.id}"`);
  }
  const levels = new Set(model.levels.map((l) => l.id));
  const ids = modelIds(model);
  const placed = new Set<string>();
  seed.placements.forEach((p, i) => {
    const at = `placements[${i}]`;
    if (placed.has(p.id)) add(`${at}.id`, `Duplicate placement id "${p.id}"`);
    placed.add(p.id);
    if (ids.has(p.id)) add(`${at}.id`, `"${p.id}" is already an id in the home model`);
    if (!levels.has(p.levelId)) add(`${at}.levelId`, `Level "${p.levelId}" is not in the home`);
    const type = catalog.get(p.typeId);
    if (!type) return add(`${at}.typeId`, `Type "${p.typeId}" is not in the catalogue`);
    if (!isPlacedKind(type)) {
      return add(`${at}.typeId`, `Type "${p.typeId}" is not a furniture, fixture or outdoor type`);
    }
    const mounted = mountingIssue(type, p.mounting ?? 'floor', p.elevation ?? 0);
    if (mounted) add(`${at}.mounting`, mounted);
    const inRoom = outdoorRoomIssue(model, type, p.levelId, p.position);
    if (inRoom) add(`${at}.position`, inRoom);
    const parsed = basicOverridesSchema(type).safeParse(p.params);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        add(`${at}.params${issue.path.map((k) => `.${String(k)}`).join('')}`, issue.message);
      }
    }
  });

  const uses = new Map<string, ModelUse>(modelUses(model).map((u) => [u.id, u]));
  const overridden = new Set<string>();
  seed.openingOverrides.forEach((o, i) => {
    const at = `openingOverrides[${i}]`;
    if (overridden.has(o.useId)) add(`${at}.useId`, `Duplicate override of "${o.useId}"`);
    overridden.add(o.useId);
    const use = uses.get(o.useId);
    if (!use) return add(`${at}.useId`, `Use "${o.useId}" is not in the home model`);
    if (use.typeId !== o.typeId) {
      return add(
        `${at}.typeId`,
        `The use is a "${use.typeId}" in the home model, not "${o.typeId}"`,
      );
    }
    const type = catalog.get(o.typeId);
    if (!type) return add(`${at}.typeId`, `Type "${o.typeId}" is not in the catalogue`);
    const parsed = basicOverridesSchema(type).safeParse(o.params);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        add(`${at}.params${issue.path.map((k) => `.${String(k)}`).join('')}`, issue.message);
      }
      return;
    }
    if (use.hole) {
      for (const message of openingFitIssues(
        type,
        effectiveParams(type, o.params).values,
        use.hole,
      )) {
        add(`${at}.params`, message);
      }
    }
  });

  const noteIds = new Set<string>();
  seed.notes.forEach((n, i) => {
    const at = `notes[${i}]`;
    if (noteIds.has(n.id)) add(`${at}.id`, `Duplicate note id "${n.id}"`);
    noteIds.add(n.id);
    if (n.subject.kind === 'type' && !subjectTypeName(n.subject.id)) {
      add(`${at}.subject.id`, `Type "${n.subject.id}" is not in the catalogue`);
    }
    if (n.subject.kind === 'use' && !uses.has(n.subject.id) && !placed.has(n.subject.id)) {
      add(`${at}.subject.id`, `Use "${n.subject.id}" is neither in the home model nor placed`);
    }
  });
  return issues;
}

export function seedGeometryIssues(seed: HomeSeed, model: HomeModel): GeometryIssue[] {
  return createGeometryCheck(model).issues(seed.placements, { overrides: seed.openingOverrides });
}

export const SeedGeometryIssue = z.object({
  pieceId: z.string(),
  typeId: z.string(),
  rule: z.string(),
  severity: z.enum(['error', 'warning']),
  hits: z.array(z.string()),
  message: z.string(),
});

export const SeedParams = z.object({ homeId: HomeId });

const Ids = z.array(z.string());

export const SeedNoteChanges = z.object({ created: Ids, updated: Ids, deleted: Ids });
export type SeedNoteChanges = z.infer<typeof SeedNoteChanges>;

export const SeedChanges = z.object({
  homeId: HomeId,
  placements: z.object({ created: Ids, updated: Ids, restored: Ids, removed: Ids }),
  openingOverrides: z.object({ set: Ids, cleared: Ids }),
  notes: SeedNoteChanges,
  geometry: z.array(SeedGeometryIssue).optional(),
});
export type SeedChanges = z.infer<typeof SeedChanges>;

export const SeedSyncReport = z.object({ homes: z.array(SeedChanges), typeNotes: SeedNoteChanges });
export type SeedSyncReport = z.infer<typeof SeedSyncReport>;
