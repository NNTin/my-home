import { loadConfig } from './core/config';
import { createDatabase } from './db/client';
import { resetDatabase } from './db/reset';
import { seedHomes } from './db/seed';
import { messageOf } from './core/errors';

const config = loadConfig();
if (!config.allowDatabaseReset) {
  console.error('refusing to reset the database: ALLOW_DATABASE_RESET is not true');
  process.exit(1);
}

const database = createDatabase(config, { error: (obj, msg) => console.error(msg, obj) });
try {
  await resetDatabase(database.db);
  await database.migrate();
  const files = config.seedFile ? [config.seedFile] : undefined;
  for (const result of await seedHomes(database.db, { files })) {
    console.log(`database reset: migrations applied, home "${result.id}" ${result.status}`);
  }
} catch (err) {
  console.error(messageOf(err));
  process.exitCode = 1;
} finally {
  await database.close();
}
