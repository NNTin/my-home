import { diagnosticsMigrationsFolder } from '../paths';
import { DIAGNOSTICS_SCHEMA } from './diagnostics-schema';
import { migrateSchema, readSchemaMigrations, type SchemaMigration } from './schema-migrate';
import type { Db } from './types';

export const readDiagnosticsMigrations = (
  folder = diagnosticsMigrationsFolder,
): SchemaMigration[] => readSchemaMigrations(folder);

export const migrateDiagnostics = (
  db: Db,
  migrations = readDiagnosticsMigrations(),
): Promise<string[]> =>
  migrateSchema(db, {
    schema: DIAGNOSTICS_SCHEMA,
    folder: diagnosticsMigrationsFolder,
    lockKey: 7216004,
    migrations,
  });
