import type { HomeId } from '@my-home/shared';
import { HomeSettingsState, type HomeModel, type HomeSettings } from '@my-home/shared';
import { eq } from 'drizzle-orm';
import { lockRows, versionedWrite, writeLocked } from '../write';
import type { Db } from './types';
import { recordHistory, sameJson, type HistoryActor, type Tx } from './history';
import { requireHome } from './homes';
import { homeSettings, type HomeSettingsRow } from './userdata-schema';

const WORDS = { is: 'the settings are', was: 'the settings were' };

const toHomeSettings = (homeId: HomeId, row: HomeSettingsRow | undefined): HomeSettings => ({
  homeId,
  magneticDeclination: row?.magneticDeclination ?? null,
  version: row?.version ?? 0,
  updatedAt: row ? row.updatedAt.toISOString() : null,
});

export const settingsState = (
  row: Pick<HomeSettingsRow, 'magneticDeclination'> | undefined,
): HomeSettingsState =>
  HomeSettingsState.parse({ params: {}, magneticDeclination: row?.magneticDeclination ?? null });

export function withSettings(model: HomeModel, settings: HomeSettings): HomeModel {
  if (!settings.magneticDeclination) return model;
  return {
    ...model,
    building: { ...model.building, magneticDeclination: settings.magneticDeclination },
  };
}

export function homeSettingsStore(db: Db) {
  const find = async (tx: Db | Tx, homeId: HomeId) => {
    const [row] = await tx.select().from(homeSettings).where(eq(homeSettings.homeId, homeId));
    return row;
  };

  return {
    async find(homeId: HomeId): Promise<HomeSettings> {
      return toHomeSettings(homeId, await find(db, homeId));
    },

    async get(homeId: HomeId): Promise<HomeSettings> {
      await requireHome(db, homeId);
      return toHomeSettings(homeId, await find(db, homeId));
    },

    async put(
      homeId: HomeId,
      input: { version: number; magneticDeclination: HomeSettings['magneticDeclination'] },
      actor: HistoryActor,
    ): Promise<HomeSettings> {
      const declination = input.magneticDeclination;
      const row = await versionedWrite(db, {
        table: homeSettings,
        row: eq(homeSettings.homeId, homeId),
        expected: input.version,
        words: WORDS,
        within: (tx) => requireHome(tx, homeId),
        absent: 'first write',
        change: (current) =>
          sameJson(current?.magneticDeclination ?? null, declination)
            ? { same: true }
            : current
              ? { set: { magneticDeclination: declination } }
              : { insert: { homeId, magneticDeclination: declination } },
        record: (tx, current, written) =>
          recordHistory(tx, {
            homeId,
            useId: homeId,
            useKind: 'home',
            action: 'update',
            actor,
            before: settingsState(current),
            after: settingsState(written),
          }),
      });
      return toHomeSettings(homeId, row);
    },

    state: async (homeId: HomeId) => settingsState(await find(db, homeId)),

    async lockState(tx: Tx, homeId: HomeId, _useId?: string) {
      const [row] = await lockRows(tx, homeSettings, eq(homeSettings.homeId, homeId));
      return row && { row, state: settingsState(row) };
    },

    async applyState(
      tx: Tx,
      row: HomeSettingsRow,
      state: HomeSettingsState,
      recorded: (
        tx: Tx,
        before: HomeSettingsRow | undefined,
        after: HomeSettingsRow,
      ) => Promise<unknown>,
    ) {
      const updated = await writeLocked(tx, {
        table: homeSettings,
        row: eq(homeSettings.homeId, row.homeId),
        words: WORDS,
        current: row,
        change: { set: { magneticDeclination: state.magneticDeclination ?? null } },
        record: recorded,
      });
      return updated!;
    },

    toHomeSettings,
  };
}
export type HomeSettingsStore = ReturnType<typeof homeSettingsStore>;
