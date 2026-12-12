import { pino } from 'pino';
import { buildApp, loggerOptions } from './app';
import { loadConfig } from './core/config';
import { createDatabase } from './db/client';
import { photoStore } from './db/photos';
import { placementStore } from './db/placements';
import { seedHomes } from './db/seed';

const config = loadConfig();
const logger = pino(loggerOptions(config));
const database = createDatabase(config, logger);
const app = await buildApp(config, database, logger);
app.addHook('onClose', () => database.close());

try {
  if (config.migrateOnStart) {
    await database.migrate();
    app.log.info({ driver: database.driver }, 'migrations applied');
  }
  if (config.seedOnStart) {
    const files = config.seedFile ? { files: [config.seedFile] } : {};
    for (const result of await seedHomes(database.db, files)) {
      app.log.info(result, 'seed finished');
    }
  }
  await app.listen({ host: config.host, port: config.port });

  const photos = photoStore(database.db, { retentionDays: config.photoTrashRetentionDays });
  const placements = placementStore(database.db, {
    retentionDays: config.userdataTrashRetentionDays,
  });
  const purgeExpired = () =>
    Promise.all([
      photos.purgeExpired().then(
        (result) => {
          if (result.purgedPhotos + result.purgedRequests + result.purgedGeneratedImages > 0)
            app.log.info(result, 'trash purged');
        },
        (err: unknown) => app.log.error({ err }, 'purging the trash failed'),
      ),
      placements.purgeExpired().then(
        (result) => {
          if (result.purgedPlacements > 0) app.log.info(result, 'placement trash purged');
        },
        (err: unknown) => app.log.error({ err }, 'purging the placement trash failed'),
      ),
    ]);
  void purgeExpired();
  setInterval(() => void purgeExpired(), 60 * 60 * 1000).unref();
} catch (err) {
  app.log.fatal({ err }, 'failed to start');
  await app.close();
  process.exit(1);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, 'shutting down');
    void app.close().then(() => process.exit(0));
  });
}
