import type { SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from './types';

const ANY_ROW = z.record(z.string(), z.unknown());

export async function rowsOf(db: Db, query: SQL): Promise<Record<string, unknown>[]>;
export async function rowsOf<Row extends z.ZodType>(
  db: Db,
  query: SQL,
  row: Row,
): Promise<z.output<Row>[]>;
export async function rowsOf(db: Db, query: SQL, row: z.ZodType = ANY_ROW): Promise<unknown[]> {
  return z.object({ rows: z.array(row) }).parse(await db.execute(query)).rows;
}
