import type { HomeId } from '@my-home/shared';
import { HomeModel, HOME_SCHEMA_VERSION, type HomeSummary } from '@my-home/shared';
import { asc, eq } from 'drizzle-orm';
import { conflict, notFound } from '../core/errors';
import { atomically, insertIfAbsent, lockSelected, type TxOf } from '../write';
import type { Db } from './types';
import { homes, type HomeRow } from './schema';
import { layoutHeads } from './layout-schema';

const toSummary = (
  row: Pick<HomeRow, 'id' | 'name' | 'schemaVersion' | 'createdAt' | 'updatedAt'>,
): HomeSummary => ({
  id: row.id,
  name: row.name,
  schemaVersion: row.schemaVersion,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const columns = (model: HomeModel) => ({
  name: model.name,
  schemaVersion: HOME_SCHEMA_VERSION,
  model,
});

export async function writeHomeProjection(tx: TxOf<Db>, model: HomeModel, exists: boolean) {
  const values = columns(model);
  if (!exists && (await insertIfAbsent(tx, homes, { id: model.id, ...values })).length)
    return 'inserted' as const;
  await tx
    .update(homes)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(homes.id, model.id));
  return 'replaced' as const;
}

export async function requireHome(db: Db | TxOf<Db>, homeId: HomeId) {
  const [row] = await db.select({ id: homes.id }).from(homes).where(eq(homes.id, homeId));
  if (!row) throw notFound('Home', homeId);
}

export function homeStore(db: Db) {
  return {
    async list(limit: number): Promise<HomeSummary[]> {
      const rows = await db
        .select({
          id: homes.id,
          name: homes.name,
          schemaVersion: homes.schemaVersion,
          createdAt: homes.createdAt,
          updatedAt: homes.updatedAt,
        })
        .from(homes)
        .orderBy(asc(homes.createdAt), asc(homes.id))
        .limit(limit);
      return rows.map(toSummary);
    },

    async get(id: HomeId): Promise<HomeModel | undefined> {
      const [row] = await db.select({ model: homes.model }).from(homes).where(eq(homes.id, id));
      return row?.model;
    },

    async insert(model: HomeModel): Promise<boolean> {
      const rows = await insertIfAbsent(db, homes, { id: model.id, ...columns(model) });
      return rows.length > 0;
    },

    async replace(model: HomeModel): Promise<boolean> {
      return atomically(db, async (tx) => {
        const [current] = await lockSelected(tx, homes, { id: homes.id }, eq(homes.id, model.id));
        if (!current) return false;
        const [managed] = await tx
          .select({ id: layoutHeads.homeId })
          .from(layoutHeads)
          .where(eq(layoutHeads.homeId, model.id));
        if (managed) throw conflict('This home uses layout proposals for geometry changes');
        await writeHomeProjection(tx, model, true);
        return true;
      });
    },

    async upsert(model: HomeModel): Promise<'created' | 'replaced'> {
      if (await this.insert(model)) return 'created';
      await this.replace(model);
      return 'replaced';
    },
  };
}
export type HomeStore = ReturnType<typeof homeStore>;
