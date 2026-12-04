import { HomeId } from '@my-home/shared';
import {
  basicOverridesSchema,
  catalog,
  defaultElevation,
  effectiveParams,
  formatIssues,
  furnitureFitIssues,
  heightFitIssues,
  isPlacedKind,
  outdoorAreaAt,
  outdoorRoomIssue,
  mountingIssue,
  mountingsFor,
  roomAt,
  type CatalogType,
  type HomeModel,
  type ParamValues,
  type Placement,
  type PlacementMounting,
  type UseState,
} from '@my-home/shared';
import type { PlacementCommandReceipt } from '@my-home/shared/android';
import { and, asc, eq, isNull, like, lt } from 'drizzle-orm';
import { conflict, notFound, refused } from '../core/errors';
import {
  atomically,
  insertIfAbsent,
  lockRows,
  once,
  receiptOf,
  versionedIn,
  versionedWrite,
  writeLocked,
} from '../write';
import type { Db } from './types';
import { recordHistory, sameJson, type HistoryActor, type Tx } from './history';
import { homeStore, requireHome } from './homes';
import {
  history,
  issuedIds,
  placementCommands,
  placements,
  type PlacementRow,
} from './userdata-schema';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_ID = 64;

export interface CreateInput {
  typeId: string;
  levelId: string;
  position: { x: number; z: number };
  rotationY: number;
  mounting?: PlacementMounting;
  elevation?: number;
  params: Record<string, unknown>;
  name?: string;
}

export interface UpdateInput {
  version: number;
  name?: string;
  levelId?: string;
  position?: { x: number; z: number };
  rotationY?: number;
  mounting?: PlacementMounting;
  elevation?: number;
  params?: Record<string, unknown>;
}

function collect(value: unknown, key: string, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) collect(item, key, into);
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === key && typeof v === 'string') into.add(v);
      else collect(v, key, into);
    }
  }
  return into;
}

export const placementState = (row: PlacementRow): UseState => ({
  name: row.name,
  params: row.params,
  levelId: row.levelId,
  roomId: row.roomId,
  position: { x: row.x, z: row.z },
  rotationY: row.rotationY,
  mounting: row.mounting,
  elevation: row.elevation,
  removed: row.removedAt !== null,
});

const WORDS = { is: 'the use is', was: 'the use was' };

export function validOverrides(type: CatalogType, params: unknown): ParamValues {
  const parsed = basicOverridesSchema(type).safeParse(params);
  if (parsed.success) return parsed.data;
  const issues = formatIssues(parsed.error).map((i) => ({
    path: i.path ? `params.${i.path}` : 'params',
    message: i.message,
  }));
  const first = issues[0]!;
  throw refused('invalid', `Invalid params: ${first.path}: ${first.message}`, issues);
}

const checkMounting = (type: CatalogType, mounting: PlacementMounting, elevation: number) => {
  const issue = mountingIssue(type, mounting, elevation);
  if (issue) throw refused('invalid', issue, [{ path: 'mounting', message: issue }]);
};

const checkOutside = (
  model: HomeModel,
  type: CatalogType,
  levelId: string,
  at: { x: number; z: number },
) => {
  const issue = outdoorRoomIssue(model, type, levelId, at);
  if (issue) throw refused('unfit', issue, [{ path: 'position', message: issue }]);
};

const tooHigh = (issues: string[]) =>
  refused(
    'unfit',
    issues[0]!,
    issues.map((message) => ({ path: 'elevation', message })),
  );

const furnitureType = (typeId: string): CatalogType => {
  const type = catalog.get(typeId);
  if (!type) throw refused('invalid', `Unknown type "${typeId}"`);
  if (!isPlacedKind(type)) {
    throw refused('invalid', `Type "${typeId}" is not a furniture, fixture or outdoor type`);
  }
  return type;
};

const levelOf = (model: HomeModel, levelId: string) => {
  const level = model.levels.find((l) => l.id === levelId);
  if (!level) throw notFound('Level', levelId);
  return level;
};

const roomOf = (model: HomeModel, levelId: string, position: { x: number; z: number }) => {
  const ref = roomAt(model, levelId, position);
  return ref ? model.rooms.find((r) => r.id === ref.id) : undefined;
};

export type PlacementCommand = Omit<
  PlacementCommandReceipt,
  'placementId' | 'version' | 'response'
>;

export function placementStore(db: Db, options: { retentionDays: number }) {
  const retentionMs = options.retentionDays * DAY_MS;
  const homes = homeStore(db);

  const toPlacement = (row: PlacementRow): Placement => ({
    id: row.id,
    homeId: row.homeId,
    typeId: row.typeId,
    name: row.name,
    levelId: row.levelId,
    roomId: row.roomId,
    position: { x: row.x, z: row.z },
    rotationY: row.rotationY,
    mounting: row.mounting,
    elevation: row.elevation,
    params: row.params,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    removedAt: row.removedAt ? row.removedAt.toISOString() : null,
    purgeAt: row.removedAt ? new Date(row.removedAt.getTime() + retentionMs).toISOString() : null,
  });

  const model = async (homeId: HomeId) => {
    const found = await homes.get(homeId);
    if (!found) throw notFound('Home', homeId);
    return found;
  };

  const rowOf = (homeId: HomeId, id: string) =>
    and(eq(placements.homeId, homeId), eq(placements.id, id))!;

  const record =
    (
      homeId: HomeId,
      id: string,
      action: 'create' | 'import' | 'update' | 'remove' | 'restore',
      actor: HistoryActor,
    ) =>
    (tx: Tx, before: PlacementRow | undefined, after: PlacementRow) =>
      recordHistory(tx, {
        homeId,
        useId: id,
        useKind: 'placement',
        action,
        actor,
        before: before ? placementState(before) : null,
        after: placementState(after),
      });

  const issueId = async (
    tx: Tx,
    homeId: HomeId,
    m: HomeModel,
    typeId: string,
    levelId: string,
    room: HomeModel['rooms'][number] | undefined,
  ) => {
    const area = room?.apartmentId?.replace(/^apt-/, '') || levelId;
    const variant = typeId.slice(typeId.indexOf('.') + 1);
    const prefixFor = (n: number) =>
      `${area.slice(0, Math.max(1, MAX_ID - variant.length - String(n).length - 2))}-${variant}`;
    const taken = collect(m, 'id');
    const highest = async (prefix: string) => {
      const rows = await tx
        .select({ id: issuedIds.id })
        .from(issuedIds)
        .where(
          and(
            eq(issuedIds.homeId, homeId),
            like(issuedIds.id, `${prefix.replace(/[\\%_]/g, '\\$&')}-%`),
          ),
        );
      const pattern = new RegExp(`^${prefix.replace(/[-]/g, '\\-')}-(\\d+)$`);
      return Math.max(0, ...rows.map((r) => Number(pattern.exec(r.id)?.[1] ?? 0)));
    };
    let n = (await highest(prefixFor(1))) + 1;
    for (;;) {
      const id = `${prefixFor(n)}-${n}`;
      if (!taken.has(id)) {
        const inserted = await insertIfAbsent(tx, issuedIds, { homeId, id });
        if (inserted.length > 0) return id;
      }
      n++;
    }
  };

  const autoName = async (
    tx: Tx,
    homeId: HomeId,
    m: HomeModel,
    typeName: string,
    place: string,
  ) => {
    const taken = collect(m, 'name');
    const rows = await tx
      .select({ name: placements.name })
      .from(placements)
      .where(eq(placements.homeId, homeId));
    for (const row of rows) taken.add(row.name);
    const base = `${place} · ${typeName}`;
    if (!taken.has(base)) return base;
    for (let k = 2; ; k++) if (!taken.has(`${base} ${k}`)) return `${base} ${k}`;
  };

  const commanded = (
    command: PlacementCommand | undefined,
    work: (tx: Tx) => Promise<Placement>,
  ): Promise<Placement> =>
    atomically(db, async (tx) => {
      if (!command) return work(tx);
      const { result } = await once(
        tx,
        {
          table: placementCommands,
          principalId: command.principalId,
          key: command.commandId,
          requestHash: command.requestSha256,
          different: (_stored: PlacementCommandReceipt) =>
            conflict(`Command "${command.commandId}" was sent with another request`, {
              conflicts: ['command'],
            }),
        },
        async (): Promise<PlacementCommandReceipt> => {
          const placement = await work(tx);
          return {
            ...command,
            placementId: placement.id,
            version: placement.version,
            response: placement,
          };
        },
      );
      return result.response as Placement;
    });

  const store = {
    toPlacement,

    async list(homeId: HomeId, includeRemoved: boolean): Promise<Placement[]> {
      await model(homeId);
      const rows = await db
        .select()
        .from(placements)
        .where(
          and(
            eq(placements.homeId, homeId),
            includeRemoved ? undefined : isNull(placements.removedAt),
          ),
        )
        .orderBy(asc(placements.createdAt), asc(placements.id));
      return rows.map(toPlacement);
    },

    async create(
      homeId: HomeId,
      input: CreateInput,
      actor: HistoryActor,
      command?: PlacementCommand,
    ): Promise<Placement> {
      const m = await model(homeId);
      const type = furnitureType(input.typeId);
      const level = levelOf(m, input.levelId);
      const params = validOverrides(type, input.params);
      const mounting = input.mounting ?? mountingsFor(type)[0]!;
      const elevation = input.elevation ?? defaultElevation(type, mounting);
      checkMounting(type, mounting, elevation);
      const values = effectiveParams(type, params).values;
      const high = heightFitIssues(
        m,
        type,
        values,
        { ...input.position, levelId: level.id },
        mounting,
        elevation,
      );
      if (high.length > 0) throw tooHigh(high);
      checkOutside(m, type, level.id, input.position);
      return commanded(command, async (tx) =>
        toPlacement(
          await store.insert(
            tx,
            homeId,
            m,
            { ...input, typeId: type.id, params, mounting, elevation },
            actor,
            'create',
            { typeName: type.name, levelName: level.name },
          ),
        ),
      );
    },

    async command(principalId: string, commandId: string) {
      const receipt = await receiptOf<typeof placementCommands, PlacementCommandReceipt>(
        db,
        placementCommands,
        principalId,
        commandId,
      );
      if (!receipt) return undefined;
      const home = HomeId.safeParse(receipt.homeId);
      if (!home.success) return { receipt, present: false };
      const [row] = await db
        .select({ removedAt: placements.removedAt })
        .from(placements)
        .where(rowOf(home.data, receipt.placementId));
      return { receipt, present: row !== undefined && row.removedAt === null };
    },

    async insert(
      tx: Tx,
      homeId: HomeId,
      m: HomeModel,
      input: Omit<CreateInput, 'params'> & { params: ParamValues },
      actor: HistoryActor,
      action: 'create' | 'import',
      names: { typeName: string; levelName: string },
    ): Promise<PlacementRow> {
      const room = m.levels.some((l) => l.id === input.levelId)
        ? roomOf(m, input.levelId, input.position)
        : undefined;
      const id = await issueId(tx, homeId, m, input.typeId, input.levelId, room);
      const area = room ? undefined : outdoorAreaAt(m, input.position.x, input.position.z);
      const name =
        input.name ??
        (await autoName(
          tx,
          homeId,
          m,
          names.typeName,
          room?.name ?? area?.name ?? names.levelName,
        ));
      const inserted = await writeLocked(tx, {
        table: placements,
        row: rowOf(homeId, id),
        words: WORDS,
        current: undefined,
        change: {
          insert: {
            homeId,
            id,
            typeId: input.typeId,
            name,
            levelId: input.levelId,
            roomId: room?.id ?? null,
            x: input.position.x,
            z: input.position.z,
            rotationY: input.rotationY,
            mounting: input.mounting ?? 'floor',
            elevation: input.elevation ?? 0,
            params: input.params,
          },
        },
        record: record(homeId, id, action, actor),
      });
      return inserted!;
    },

    async update(
      homeId: HomeId,
      id: string,
      input: UpdateInput,
      actor: HistoryActor,
      command?: PlacementCommand,
    ): Promise<Placement> {
      const m = await model(homeId);
      const change = (current: PlacementRow) => {
        const type = catalog.get(current.typeId);
        let params = current.params;
        if (input.params !== undefined) {
          if (!type)
            throw refused('unfit', `Type "${current.typeId}" is no longer in the catalogue`);
          params = validOverrides(type, input.params);
        }
        const levelId = input.levelId ?? current.levelId;
        if (input.levelId !== undefined) levelOf(m, levelId);
        const position = input.position ?? { x: current.x, z: current.z };
        const moved = input.position !== undefined || levelId !== current.levelId;
        const room = moved
          ? roomOf(m, levelId, position)
          : m.rooms.find((r) => r.id === current.roomId);
        const roomId = moved ? (room?.id ?? null) : current.roomId;
        const rotationY = input.rotationY ?? current.rotationY;
        const mounting = input.mounting ?? current.mounting;
        const elevation = input.elevation ?? (mounting === 'ceiling' ? 0 : current.elevation);
        const mounted = mounting !== current.mounting || elevation !== current.elevation;
        if (type && mounted) checkMounting(type, mounting, elevation);
        if (type && moved) checkOutside(m, type, levelId, position);

        if (type && (mounted || moved || !sameJson(params, current.params))) {
          const height = (
            p: ParamValues,
            at: typeof position,
            lev: string,
            mo: PlacementMounting,
            el: number,
          ) =>
            heightFitIssues(
              m,
              type,
              effectiveParams(type, p).values,
              { ...at, levelId: lev },
              mo,
              el,
            );
          const fitted = height(
            current.params,
            { x: current.x, z: current.z },
            current.levelId,
            current.mounting,
            current.elevation,
          );
          const issues = height(params, position, levelId, mounting, elevation);
          if (fitted.length === 0 && issues.length > 0) throw tooHigh(issues);
        }

        if (type && room && !sameJson(params, current.params)) {
          const at = { ...position, rotationY };
          const fitted = furnitureFitIssues(
            type,
            effectiveParams(type, current.params).values,
            at,
            room,
          );
          const issues = furnitureFitIssues(type, effectiveParams(type, params).values, at, room);
          if (fitted.length === 0 && issues.length > 0) {
            throw refused(
              'unfit',
              issues[0]!,
              issues.map((message) => ({ path: 'params', message })),
            );
          }
        }

        const next = {
          name: input.name ?? current.name,
          levelId,
          roomId,
          x: position.x,
          z: position.z,
          rotationY,
          mounting,
          elevation,
          params,
        };
        return sameJson(placementState({ ...current, ...next }), placementState(current))
          ? { same: true as const }
          : { set: next };
      };
      return commanded(command, async (tx) => {
        const row = await versionedIn<Db, typeof placements>(tx, {
          table: placements,
          row: rowOf(homeId, id),
          expected: input.version,
          words: WORDS,
          within: (within) => requireHome(within, homeId),
          absent: () => notFound('Placement', id),
          check: (current) => {
            if (current.removedAt) {
              throw conflict(`Placement "${id}" is in the trash: restore it first`, {
                currentVersion: current.version,
                conflicts: ['removed'],
              });
            }
          },
          change: (current) => change(current!),
          record: record(homeId, id, 'update', actor),
        });
        return toPlacement(row!);
      });
    },

    async setRemoved(
      homeId: HomeId,
      id: string,
      removed: boolean,
      actor: HistoryActor,
      version?: number,
    ): Promise<Placement> {
      await model(homeId);
      const row = await versionedWrite(db, {
        table: placements,
        row: rowOf(homeId, id),
        expected: version,
        words: WORDS,
        within: (tx) => requireHome(tx, homeId),
        absent: () => notFound('Placement', id),
        check: (current) => {
          if ((current.removedAt !== null) === removed) {
            throw conflict(
              removed
                ? `Placement "${id}" is already in the trash`
                : `Placement "${id}" is not in the trash`,
              { currentVersion: current.version, conflicts: ['removed'] },
            );
          }
        },
        change: () => ({ set: { removedAt: removed ? new Date() : null } }),
        record: record(homeId, id, removed ? 'remove' : 'restore', actor),
      });
      return toPlacement(row!);
    },

    async lockState(tx: Tx, homeId: HomeId, id: string) {
      const [row] = await lockRows(tx, placements, rowOf(homeId, id));
      return row && { row, state: placementState(row) };
    },

    async applyState(
      tx: Tx,
      row: PlacementRow,
      state: UseState,
      recorded: (tx: Tx, before: PlacementRow | undefined, after: PlacementRow) => Promise<unknown>,
    ) {
      const updated = await writeLocked(tx, {
        table: placements,
        row: rowOf(row.homeId, row.id),
        words: WORDS,
        current: row,
        change: {
          set: {
            name: state.name ?? row.name,
            levelId: state.levelId ?? row.levelId,
            roomId: state.roomId === undefined ? row.roomId : state.roomId,
            x: state.position?.x ?? row.x,
            z: state.position?.z ?? row.z,
            rotationY: state.rotationY ?? row.rotationY,
            mounting: state.mounting ?? row.mounting,
            elevation: state.elevation ?? row.elevation,
            params: state.params,
            removedAt: state.removed ? (row.removedAt ?? new Date()) : null,
          },
        },
        record: recorded,
      });
      return updated!;
    },

    async purgeExpired(now = new Date()) {
      const cutoff = new Date(now.getTime() - retentionMs);
      return atomically(db, async (tx) => {
        const purged = await tx
          .delete(placements)
          .where(lt(placements.removedAt, cutoff))
          .returning({ homeId: placements.homeId, id: placements.id });
        for (const p of purged) {
          await tx
            .delete(history)
            .where(
              and(
                eq(history.homeId, p.homeId),
                eq(history.useId, p.id),
                eq(history.useKind, 'placement'),
              ),
            );
        }
        return { purgedPlacements: purged.length };
      });
    },
  };
  return store;
}
export type PlacementStore = ReturnType<typeof placementStore>;
