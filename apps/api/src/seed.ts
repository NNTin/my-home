import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig } from './core/config';
import { createDatabase } from './db/client';
import { seedHomes } from './db/seed';
import { messageOf } from './core/errors';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { replace: { type: 'boolean', default: false } },
});
const config = loadConfig();
const fileArg = positionals[0];
const file = fileArg ? resolve(process.env.INIT_CWD ?? process.cwd(), fileArg) : config.seedFile;
const files = file ? { files: [file] } : {};

const database = createDatabase(config, { error: (obj, msg) => console.error(msg, obj) });
try {
  await database.migrate();
  for (const result of await seedHomes(database.db, { ...files, replace: values.replace })) {
    console.log(`seed finished: home "${result.id}" ${result.status} (${database.driver})`);
  }
} catch (err) {
  console.error(messageOf(err));
  process.exitCode = 1;
} finally {
  await database.close();
}
