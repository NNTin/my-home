import {
  type HomeId,
  type HomeModel,
  type ParamValues,
  placementRoomAt,
  type SeedPlacement,
  type StoredUseState,
  type TypeId,
} from '@my-home/shared';
import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { lockTolerant } from '../write';
import { recordHistory, type HistoryActor, type Tx } from './history';
import { overrideState } from './opening-overrides';
import { placementState } from './placement-state';
import { notes, openingOverrides, placements } from './userdata-schema';

export interface LostRows {
  tx: Tx;
  homeId: HomeId;
  actor: HistoryActor;
  now: Date;
}

type PlacementValues = Partial<typeof placements.$inferInsert>;

export const seedState = (model: HomeModel, p: SeedPlacement): StoredUseState => ({
  name: p.name,
  params: p.params,
  levelId: p.levelId,
  roomId: placementRoomAt(model, p.levelId, p.position)?.id ?? null,
  position: { x: p.position.x, z: p.position.z },
  rotationY: p.rotationY,
  mounting: p.mounting ?? 'floor',
  elevation: p.elevation ?? 0,
  removed: false,
});

export const placementValues = (model: HomeModel, p: SeedPlacement) => {
  const target = seedState(model, p);
  return {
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
};

const gone = (what: string): never => {
  throw new Error(`${what} went away during the seed sync`);
};

const lostHistory = (l: LostRows, useId: string, useKind: 'placement' | 'opening') =>
  ({ homeId: l.homeId, useId, useKind, actor: l.actor, before: null }) as const;

export async function lockSeedPlacements(l: LostRows, wanted: Map<string, PlacementValues>) {
  const { tx, homeId, now } = l;
  const where = eq(placements.homeId, homeId);
  const { unreadable } = await lockTolerant(tx, placements, where);
  const fixed = { updated: [] as string[], removed: [] as string[] };
  for (const raw of unreadable) {
    const id = String(raw.id);
    const rawId = sql`${placements.id} = ${id}`;
    const values = wanted.get(id);
    if (!values && raw.removedAt !== null) continue;
    const set = values ? { ...values, removedAt: null } : { removedAt: now };
    const [after] = await tx
      .update(placements)
      .set({ ...set, version: sql`${placements.version} + 1`, updatedAt: now })
      .where(and(where, rawId))
      .returning({ id: placements.id });
    if (!after) gone(`placement "${id}"`);
    const [row] = values ? (await lockTolerant(tx, placements, and(where, rawId))).readable : [];
    await recordHistory(tx, {
      ...lostHistory(l, id, 'placement'),
      action: values ? 'update' : 'remove',
      after: row ? placementState(row) : null,
    });
    (values ? fixed.updated : fixed.removed).push(id);
  }
  return { rows: (await lockTolerant(tx, placements, where)).readable, ...fixed };
}

export async function lockSeedOverrides(
  l: LostRows,
  wanted: Map<string, { typeId: TypeId; params: ParamValues }>,
) {
  const { tx, homeId, now } = l;
  const where = eq(openingOverrides.homeId, homeId);
  const { unreadable } = await lockTolerant(tx, openingOverrides, where);
  const fixed = { set: [] as string[], cleared: [] as string[] };
  for (const raw of unreadable) {
    const useId = String(raw.useId);
    const seeded = wanted.get(useId);
    const [after] = await tx
      .update(openingOverrides)
      .set({
        ...(seeded ?? { params: {} }),
        version: sql`${openingOverrides.version} + 1`,
        updatedAt: now,
      })
      .where(and(where, eq(openingOverrides.useId, useId)))
      .returning();
    await recordHistory(tx, {
      ...lostHistory(l, useId, 'opening'),
      action: 'update',
      after: overrideState(after ?? gone(`override "${useId}"`)),
    });
    (seeded ? fixed.set : fixed.cleared).push(useId);
  }
  return { rows: (await lockTolerant(tx, openingOverrides, where)).readable, ...fixed };
}

export interface NoteOwner {
  homeId: unknown;
  subjectKind: unknown;
}

export async function lockSeedNote(tx: Tx, id: string) {
  const held = await lockTolerant(tx, notes, eq(notes.id, id));
  const [raw] = held.unreadable;
  const [row] = held.readable;
  const owner = raw ?? row;
  if (!owner) return undefined;
  const found: NoteOwner = { homeId: owner.homeId, subjectKind: owner.subjectKind };
  return { row, owner: found };
}

export async function lockActiveNotes(tx: Tx, homeId: HomeId | null) {
  const where: SQL | undefined = and(
    homeId === null ? isNull(notes.homeId) : eq(notes.homeId, homeId),
    isNull(notes.deletedAt),
  );
  const { readable, unreadable } = await lockTolerant(tx, notes, where);
  return [
    ...readable,
    ...unreadable.map((raw) => ({
      id: String(raw.id),
      subjectKind: String(raw.subjectKind),
      subjectId: String(raw.subjectId),
    })),
  ];
}
