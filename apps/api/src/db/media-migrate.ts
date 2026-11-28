import { mediaMigrationsFolder } from '../paths';
import type { Db } from './types';
import { MEDIA_SCHEMA } from './media-schema';
import {
  migrateSchema,
  readSchemaMigrations,
  schemaMigration,
  type SchemaMigration,
} from './schema-migrate';

export type MediaMigration = SchemaMigration;

export const mediaMigration = schemaMigration;

export const readMediaMigrations = (folder = mediaMigrationsFolder): MediaMigration[] =>
  readSchemaMigrations(folder);

export const migrateMedia = (db: Db, migrations = readMediaMigrations()): Promise<string[]> =>
  migrateSchema(db, {
    schema: MEDIA_SCHEMA,
    folder: mediaMigrationsFolder,
    lockKey: 7216001,
    migrations,
  });
