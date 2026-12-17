import type { Config } from '../core/config';
import { atomically, lockSelected } from '../write';
import { eq } from 'drizzle-orm';
import type { Database } from './client';
import { purgeHome } from './purge';
import { checkSeedNotes } from './seed-note-owners';
import { layoutHeads } from './layout-schema';
import { resetDatabase } from './reset';
import { homes } from './schema';
import {
  describeSeedGeometry,
  describeSeedSync,
  readSeedFile,
  seedFileOf,
  syncSeeds,
  type SeedInput,
} from './seed-sync';
import { HomeId, type SeedSyncReport } from '@my-home/shared';
import { describeSync, homeFiles, loadHomeFiles, syncHomes, type SyncReport } from './sync';

export interface ReleaseLog {
  info(line: string): void;
  warn(line: string): void;
}

function syncReleaseSeeds(db: Database['db'], seeds: SeedInput[]) {
  return atomically(db, async (tx) => {
    for (const id of seeds.map(({ model }) => model.id).sort())
      await lockSelected(tx, homes, { id: homes.id }, eq(homes.id, id));
    const managed = new Set(
      (await tx.select({ id: layoutHeads.homeId }).from(layoutHeads)).map(({ id }) => id),
    );
    return syncSeeds(
      tx,
      seeds.filter(({ model }) => !managed.has(model.id)),
    );
  });
}

export async function runRelease(
  database: Database,
  config: Pick<
    Config,
    'resetPublic' | 'allowDatabaseReset' | 'homeFiles' | 'purgeHomes' | 'userdataTrashRetentionDays'
  >,
  log: ReleaseLog,
  folder?: string,
): Promise<SyncReport & { seeds: SeedSyncReport }> {
  if (config.resetPublic && !config.allowDatabaseReset) {
    throw new Error('refusing to reset public: RESET_PUBLIC needs ALLOW_DATABASE_RESET=true');
  }
  const files = await homeFiles(config.homeFiles, folder);
  const models = await loadHomeFiles(files);
  log.info(`release: ${models.length} home file(s) valid: ${models.map((m) => m.id).join(', ')}`);
  const seeds: SeedInput[] = [];
  for (const [i, model] of models.entries()) {
    const seed = await readSeedFile(seedFileOf(files[i]!), model);
    if (seed) seeds.push({ model, seed });
    else {
      log.warn(
        `release: home "${model.id}" has no seed file; its placements, overrides and notes are left alone`,
      );
    }
  }
  checkSeedNotes(seeds.map(({ seed }) => seed));
  if (seeds.length > 0) {
    log.info(
      `release: ${seeds.length} seed file(s) valid: ${seeds.map((s) => s.model.id).join(', ')}`,
    );
  }
  for (const id of config.purgeHomes) {
    if (models.some((m) => m.id === id)) {
      throw new Error(`refusing to purge home "${id}": it is in the synced files`);
    }
  }
  if (config.resetPublic) {
    await resetDatabase(database.db);
    log.info('release: public reset (media and userdata kept)');
  }
  await database.migrate();
  log.info(`release: migrations applied (${database.driver})`);
  const report = await syncHomes(
    database.db,
    { models },
    { retentionDays: config.userdataTrashRetentionDays },
  );
  const { info, warn } = describeSync(report);
  info.forEach((line) => log.info(line));
  warn.forEach((line) => log.warn(line));
  const seeded = await syncReleaseSeeds(database.db, seeds);
  describeSeedSync(seeded).forEach((line) => log.info(line));
  describeSeedGeometry(seeded).forEach((line) => log.warn(line));
  for (const id of config.purgeHomes) {
    const home = HomeId.safeParse(id);
    if (!home.success) {
      log.warn(`release: "${id}" in PURGE_HOMES is not a home id, nothing purged`);
      continue;
    }
    const purged = await purgeHome(database.db, home.data);
    const rows = Object.entries(purged.removed)
      .map(([table, n]) => `${table}=${n}`)
      .join(' ');
    log.info(`release: purged home "${id}": ${rows}`);
    log.info(
      `release: home "${id}" keeps ${purged.photoIds.length} photo(s) and ${purged.photoRequests} photo request(s) (never deleted)` +
        (purged.photoIds.length > 0 ? `: ${purged.photoIds.join(', ')}` : ''),
    );
  }
  return { ...report, seeds: seeded };
}
