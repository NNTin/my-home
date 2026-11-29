import type { HomeModel, HomeSettings, UseState } from '@my-home/shared';
import { eq } from 'drizzle-orm';
import { conflict, notFound } from '../core/errors';
import type { Db } from './types';
import { recordHistory, sameJson, type HistoryActor, type Tx } from './history';
import { homes } from './schema';
import { homeSettings, type HomeSettingsRow } from './userdata-schema';

const toHomeSettings = (homeId: string, row: HomeSettingsRow | undefined): HomeSettings => ({
  homeId,
  magneticDeclination: row?.magneticDeclination ?? null,
  version: row?.version ?? 0,
  updatedAt: row ? row.updatedAt.toISOString() : null,
});

export const settingsState = (
  row: Pick<HomeSettingsRow, 'magneticDeclination'> | undefined,
): UseState => ({ params: {}, magneticDeclination: row?.magneticDeclination ?? null });

export function withSettings(model: HomeModel, settings: HomeSettings): HomeModel {
  if (!settings.magneticDeclination) return model;
  return {
    ...model,
    building: { ...model.building, magneticDeclination: settings.magneticDeclination },
  };
}

export function homeSettingsStore(db: Db) {
  const find = async (tx: Db | Tx, homeId: string) => {
    const [row] = await tx.select().from(homeSettings).where(eq(homeSettings.homeId, homeId));
    return row;
  };

  const requireHome = async (homeId: string, tx: Tx | Db = db) => {
    const [row] = await tx.select({ id: homes.id }).from(homes).where(eq(homes.id, homeId));
    if (!row) throw notFound('Home', homeId);
  };

  return {
    async find(homeId: string): Promise<HomeSettings> {
      return toHomeSettings(homeId, await find(db, homeId));
    },

    async get(homeId: string): Promise<HomeSettings> {
      await requireHome(homeId);
      return toHomeSettings(homeId, await find(db, homeId));
    },

    async put(
      homeId: string,
      input: { version: number; magneticDeclination: HomeSettings['magneticDeclination'] },
      actor: HistoryActor,
    ): Promise<HomeSettings> {
      const row = await db.transaction(async (tx) => {
        await requireHome(homeId, tx);
        const [current] = await tx
          .select()
          .from(homeSettings)
          .where(eq(homeSettings.homeId, homeId))
          .for('update');
        const currentVersion = current?.version ?? 0;
        if (currentVersion !== input.version) {
          throw conflict(
            `Version ${input.version} is stale: the settings are at version ${currentVersion}; reload and retry`,
            { currentVersion, conflicts: ['version'] },
          );
        }
        const declination = input.magneticDeclination;
        if (sameJson(current?.magneticDeclination ?? null, declination)) return current;
        const [written] = current
          ? await tx
              .update(homeSettings)
              .set({
                magneticDeclination: declination,
                version: current.version + 1,
                updatedAt: new Date(),
              })
              .where(eq(homeSettings.homeId, homeId))
              .returning()
          : await tx
              .insert(homeSettings)
              .values({ homeId, magneticDeclination: declination })
              .onConflictDoNothing()
              .returning();
        if (!written) {
          throw conflict(
            `Version ${input.version} is stale: the settings were just created; reload and retry`,
            { currentVersion: 1, conflicts: ['version'] },
          );
        }
        await recordHistory(tx, {
          homeId,
          useId: homeId,
          useKind: 'home',
          action: 'update',
          actor,
          before: settingsState(current),
          after: settingsState(written),
        });
        return written;
      });
      return toHomeSettings(homeId, row);
    },

    state: async (homeId: string) => settingsState(await find(db, homeId)),

    async lockState(tx: Tx, homeId: string) {
      const [row] = await tx
        .select()
        .from(homeSettings)
        .where(eq(homeSettings.homeId, homeId))
        .for('update');
      return row && { row, state: settingsState(row) };
    },

    async applyState(tx: Tx, row: HomeSettingsRow, state: UseState) {
      const [updated] = await tx
        .update(homeSettings)
        .set({
          magneticDeclination: state.magneticDeclination ?? null,
          version: row.version + 1,
          updatedAt: new Date(),
        })
        .where(eq(homeSettings.homeId, row.homeId))
        .returning();
      return updated!;
    },

    toHomeSettings,
  };
}
export type HomeSettingsStore = ReturnType<typeof homeSettingsStore>;
