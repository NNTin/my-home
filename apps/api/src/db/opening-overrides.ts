import type { HomeId } from '@my-home/shared';
import {
  catalog,
  effectiveParams,
  modelUses,
  openingFitIssues,
  OverrideState,
  type OpeningOverride,
} from '@my-home/shared';
import { and, asc, eq } from 'drizzle-orm';
import { gone, notFound, refused } from '../core/errors';
import { lockRows, versionedWrite, writeLocked } from '../write';
import type { Db } from './types';
import { recordHistory, sameJson, type HistoryActor, type Tx } from './history';
import { homeStore, requireHome } from './homes';
import { validOverrides } from './placements';
import { openingOverrides, type OpeningOverrideRow } from './userdata-schema';

const WORDS = { is: 'the override is', was: 'the override was' };

export const toOpeningOverride = (row: OpeningOverrideRow): OpeningOverride => ({
  homeId: row.homeId,
  useId: row.useId,
  typeId: row.typeId,
  params: row.params,
  version: row.version,
  updatedAt: row.updatedAt.toISOString(),
});

export const overrideState = (row: Pick<OpeningOverrideRow, 'params'> | undefined): OverrideState =>
  OverrideState.parse({ params: row?.params ?? {} });

export function openingOverrideStore(db: Db) {
  const homes = homeStore(db);

  return {
    async list(homeId: HomeId): Promise<OpeningOverride[]> {
      if (!(await homes.get(homeId))) throw notFound('Home', homeId);
      const rows = await db
        .select()
        .from(openingOverrides)
        .where(eq(openingOverrides.homeId, homeId))
        .orderBy(asc(openingOverrides.useId));
      return rows.map(toOpeningOverride);
    },

    async put(
      homeId: HomeId,
      useId: string,
      input: { version: number; params: Record<string, unknown> },
      actor: HistoryActor,
    ): Promise<OpeningOverride> {
      const model = await homes.get(homeId);
      if (!model) throw notFound('Home', homeId);
      const use = modelUses(model).find((u) => u.id === useId);
      if (!use) throw gone(`Use "${useId}" is not in the home model of "${homeId}"`);
      const type = catalog.get(use.typeId)!;
      const params = validOverrides(type, input.params);
      const issues = use.hole
        ? openingFitIssues(type, effectiveParams(type, params).values, use.hole)
        : [];
      if (issues.length > 0) {
        throw refused(
          'unfit',
          issues[0]!,
          issues.map((message) => ({ path: 'params', message })),
        );
      }

      const row = await versionedWrite(db, {
        table: openingOverrides,
        row: and(eq(openingOverrides.homeId, homeId), eq(openingOverrides.useId, useId))!,
        expected: input.version,
        words: WORDS,
        within: (tx) => requireHome(tx, homeId),
        absent: 'first write',
        change: (current) =>
          current && current.typeId === type.id && sameJson(current.params, params)
            ? { same: true }
            : current
              ? { set: { typeId: type.id, params } }
              : { insert: { homeId, useId, typeId: type.id, params } },
        record: (tx, current, written) =>
          recordHistory(tx, {
            homeId,
            useId,
            useKind: 'opening',
            action: 'update',
            actor,
            before: overrideState(current),
            after: overrideState(written),
          }),
      });
      return toOpeningOverride(row!);
    },

    async lockState(tx: Tx, homeId: HomeId, useId: string) {
      const [row] = await lockRows(
        tx,
        openingOverrides,
        and(eq(openingOverrides.homeId, homeId), eq(openingOverrides.useId, useId)),
      );
      return row && { row, state: overrideState(row) };
    },

    async applyState(
      tx: Tx,
      row: OpeningOverrideRow,
      state: OverrideState,
      recorded: (
        tx: Tx,
        before: OpeningOverrideRow | undefined,
        after: OpeningOverrideRow,
      ) => Promise<unknown>,
    ) {
      const updated = await writeLocked(tx, {
        table: openingOverrides,
        row: and(eq(openingOverrides.homeId, row.homeId), eq(openingOverrides.useId, row.useId))!,
        words: WORDS,
        current: row,
        change: { set: { params: state.params } },
        record: recorded,
      });
      return updated!;
    },
  };
}
export type OpeningOverrideStore = ReturnType<typeof openingOverrideStore>;
