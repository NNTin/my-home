import { userdataMigrationsFolder } from '../paths';
import type { Db } from './types';
import { migrateSchema, readSchemaMigrations, type SchemaMigration } from './schema-migrate';
import { USERDATA_SCHEMA } from './userdata-schema';

export const readUserdataMigrations = (folder = userdataMigrationsFolder): SchemaMigration[] =>
  readSchemaMigrations(folder);

export const migrateUserdata = (db: Db, migrations = readUserdataMigrations()): Promise<string[]> =>
  migrateSchema(db, {
    schema: USERDATA_SCHEMA,
    folder: userdataMigrationsFolder,
    lockKey: 7216002,
    migrations,
  });
