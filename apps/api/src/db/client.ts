import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import pg from 'pg';
import type { Config } from '../core/config';
import { migrationsFolder } from '../paths';
import { migrateAccess } from './access-migrate';
import { migrateMedia } from './media-migrate';
import { migrateUserdata } from './userdata-migrate';
import * as schema from './schema';
import type { Db } from './types';

export type DbDriver = 'pglite' | 'postgres';

export interface DbLogger {
  error(obj: object, msg: string): void;
}

export interface Database {
  db: Db;
  driver: DbDriver;
  migrate(): Promise<void>;
  ping(): Promise<void>;
  close(): Promise<void>;
}

export function createDatabase(
  config: Pick<Config, 'databaseUrl' | 'pgliteDir'>,
  logger: DbLogger,
): Database {
  if (config.databaseUrl) {
    const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
    pool.on('error', (err) => logger.error({ err }, 'idle postgres client error'));
    const db = drizzlePg({ client: pool, schema });
    return {
      db: db as unknown as Db,
      driver: 'postgres',
      migrate: async () => {
        await migratePg(db, { migrationsFolder });
        await migrateMedia(db as unknown as Db);
        await migrateUserdata(db as unknown as Db);
        await migrateAccess(db as unknown as Db);
      },
      ping: async () => void (await db.execute(sql`select 1`)),
      close: () => pool.end(),
    };
  }

  const dataDir = config.pgliteDir;
  if (!dataDir.includes('://')) mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir);
  const db = drizzlePglite({ client, schema });
  return {
    db: db as unknown as Db,
    driver: 'pglite',
    migrate: async () => {
      await migratePglite(db, { migrationsFolder });
      await migrateMedia(db as unknown as Db);
      await migrateUserdata(db as unknown as Db);
      await migrateAccess(db as unknown as Db);
    },
    ping: async () => void (await db.execute(sql`select 1`)),
    close: () => client.close(),
  };
}
