import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { rowsOf } from './rows';
import { atomically } from '../write';
import type { Db } from './types';

const JournalRow = z.object({ tag: z.string(), checksum: z.string() });

export interface SchemaMigration {
  tag: string;
  statements: string[];
  checksum: string;
}

export function schemaMigration(tag: string, text: string): SchemaMigration {
  return {
    tag,
    statements: text
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter((s) => s !== ''),
    checksum: createHash('sha256').update(text).digest('hex'),
  };
}

export function readSchemaMigrations(folder: string): SchemaMigration[] {
  return readdirSync(folder)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .map((file) => schemaMigration(file.slice(0, -4), readFileSync(join(folder, file), 'utf8')));
}

export interface MigrateSchemaOptions {
  schema: string;
  folder: string;
  lockKey: number;
  migrations?: SchemaMigration[];
}

export async function migrateSchema(db: Db, options: MigrateSchemaOptions): Promise<string[]> {
  const migrations = options.migrations ?? readSchemaMigrations(options.folder);
  const schema = sql.identifier(options.schema);
  return atomically(db, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${sql.raw(String(options.lockKey))})`);
    await tx.execute(sql`create schema if not exists ${schema}`);
    await tx.execute(sql`
      create table if not exists ${schema}.schema_migrations (
        tag text primary key,
        checksum text not null,
        applied_at timestamp with time zone not null default now()
      )`);
    const journal = await rowsOf(
      tx,
      sql`select tag, checksum from ${schema}.schema_migrations`,
      JournalRow,
    );
    const applied = new Map(journal.map((row) => [row.tag, row.checksum]));

    for (const migration of migrations) {
      if (applied.has(migration.tag) && applied.get(migration.tag) !== migration.checksum) {
        throw new Error(
          `Migration checksum mismatch for ${options.schema}/${migration.tag}. ` +
            'Applied migration files are immutable: restore the original SQL and add a new ' +
            'expand-only migration for corrections. Do not rewrite the migration journal.',
        );
      }
    }

    const pending = migrations.filter((m) => !applied.has(m.tag));
    for (const migration of pending) {
      for (const statement of migration.statements) await tx.execute(sql.raw(statement));
      await tx.execute(
        sql`insert into ${schema}.schema_migrations (tag, checksum) values (${migration.tag}, ${migration.checksum})`,
      );
    }
    return pending.map((m) => m.tag);
  });
}
