import { loadConfig } from './core/config';
import { createDatabase } from './db/client';
import { runRelease } from './db/release';
import { messageOf } from './core/errors';

const config = loadConfig();
const database = createDatabase(config, { error: (obj, msg) => console.error(msg, obj) });
try {
  await runRelease(database, config, { info: console.log, warn: console.warn });
} catch (err) {
  console.error(`release failed: ${messageOf(err)}`);
  process.exitCode = 1;
} finally {
  await database.close();
}
