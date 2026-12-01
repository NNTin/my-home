import { accessMigrationsFolder } from '../paths';
import { ACCESS_SCHEMA } from './access-schema';
import { migrateSchema, readSchemaMigrations, type SchemaMigration } from './schema-migrate';
import type { Db } from './types';

export const readAccessMigrations = (folder = accessMigrationsFolder): SchemaMigration[] =>
  readSchemaMigrations(folder);

export const migrateAccess = (db: Db, migrations = readAccessMigrations()): Promise<string[]> =>
  migrateSchema(db, {
    schema: ACCESS_SCHEMA,
    folder: accessMigrationsFolder,
    lockKey: 7216003,
    migrations,
  });
