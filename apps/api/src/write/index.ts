import { and, eq, getTableColumns, sql, type SQL } from 'drizzle-orm';
import type { SelectResultFields } from 'drizzle-orm/query-builders/select.types';
import type {
  AnyPgColumn,
  PgDatabase,
  PgQueryResultHKT,
  PgTable,
  SelectedFields,
} from 'drizzle-orm/pg-core';
import { conflict, type HttpProblem } from '../core/errors';

export type AnyDb = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;
export type TxOf<D extends AnyDb> = Parameters<Parameters<D['transaction']>[0]>[0];

type Row<T extends PgTable> = T['$inferSelect'];
type Insert<T extends PgTable> = T['$inferInsert'];

export const atomically = <D extends AnyDb, R>(
  db: D,
  run: (tx: TxOf<D>) => Promise<R>,
): Promise<R> => db.transaction((tx) => run(tx as TxOf<D>));

export const snapshot = <D extends AnyDb, R>(db: D, run: (tx: TxOf<D>) => Promise<R>): Promise<R> =>
  db.transaction((tx) => run(tx as TxOf<D>), {
    isolationLevel: 'repeatable read',
    accessMode: 'read only',
  });

export async function lockRows<T extends PgTable>(
  tx: AnyDb,
  table: T,
  where: SQL | undefined,
): Promise<Row<T>[]> {
  const rows = await tx
    .select()
    .from(table as PgTable)
    .where(where)
    .for('update');
  return rows as Row<T>[];
}

export async function lockSelected<F extends SelectedFields>(
  tx: AnyDb,
  table: PgTable,
  fields: F,
  where: SQL | undefined,
): Promise<SelectResultFields<F>[]> {
  const rows = await tx.select(fields).from(table).where(where).for('update');
  return rows as SelectResultFields<F>[];
}

export interface Tolerated<T extends PgTable> {
  readable: Row<T>[];
  unreadable: Record<string, unknown>[];
}

function tolerate<T extends PgTable>(
  columns: [string, AnyPgColumn][],
  raw: Record<string, unknown>[],
): Tolerated<T> {
  const tolerated: Tolerated<T> = { readable: [], unreadable: [] };
  for (const row of raw) {
    try {
      const decoded = Object.fromEntries(
        columns.map(([key, column]) => {
          const value: unknown = row[key];
          return [key, value === null ? null : column.mapFromDriverValue(value)];
        }),
      );
      tolerated.readable.push(decoded);
    } catch {
      tolerated.unreadable.push(row);
    }
  }
  return tolerated;
}

const rawColumns = (table: PgTable) => {
  const columns = Object.entries(getTableColumns(table));
  const fields = Object.fromEntries(columns.map(([key, column]) => [key, sql`${column}`]));
  return { columns, fields };
};

export async function lockTolerant<T extends PgTable>(
  tx: AnyDb,
  table: T,
  where: SQL | undefined,
): Promise<Tolerated<T>> {
  const source: PgTable = table;
  const { columns, fields } = rawColumns(source);
  const raw = await tx.select(fields).from(source).where(where).for('update');
  return tolerate(columns, raw);
}

export async function readTolerant<T extends PgTable>(
  db: AnyDb,
  table: T,
  where: SQL | undefined,
): Promise<Tolerated<T>> {
  const source: PgTable = table;
  const { columns, fields } = rawColumns(source);
  return tolerate(columns, await db.select(fields).from(source).where(where));
}

export async function insertIfAbsent<T extends PgTable>(
  tx: AnyDb,
  table: T,
  values: Insert<T> | Insert<T>[],
): Promise<Row<T>[]> {
  const rows = await tx
    .insert(table as PgTable)
    .values(values as Insert<PgTable>)
    .onConflictDoNothing()
    .returning();
  return rows as Row<T>[];
}

type Versioned = PgTable & { version: AnyPgColumn; updatedAt: AnyPgColumn };
export type VersionedRow<T extends Versioned> = Row<T> & { version: number };

export type Change<T extends Versioned> =
  | { same: true }
  | { insert: Insert<T> }
  | { set: Partial<Omit<Insert<T>, 'version' | 'updatedAt'>> };

interface RowWrite<X, T extends Versioned> {
  table: T;
  row: SQL;
  words: { is: string; was: string };
  record: (tx: X, before: VersionedRow<T> | undefined, after: VersionedRow<T>) => Promise<unknown>;
}

export interface LockedWrite<X, T extends Versioned> extends RowWrite<X, T> {
  current: VersionedRow<T> | undefined;
  change: Change<T>;
  at?: Date;
}

export async function writeLocked<X extends AnyDb, T extends Versioned>(
  tx: X,
  write: LockedWrite<X, T>,
): Promise<VersionedRow<T> | undefined> {
  const { current, change } = write;
  const currentVersion = current?.version ?? 0;
  if ('same' in change) return current;
  let written: VersionedRow<T> | undefined;
  if ('insert' in change) {
    [written] = (await insertIfAbsent(tx, write.table, change.insert)) as VersionedRow<T>[];
  } else {
    const rows = await tx
      .update(write.table as PgTable)
      .set({ ...change.set, version: currentVersion + 1, updatedAt: write.at ?? new Date() })
      .where(write.row)
      .returning();
    written = rows[0] as VersionedRow<T> | undefined;
  }
  if (!written) {
    throw conflict(
      `Version ${currentVersion} is stale: ${write.words.was} just created; reload and retry`,
      { currentVersion: 1, conflicts: ['version'] },
    );
  }
  await write.record(tx, current, written);
  return written;
}

export interface VersionedWrite<D extends AnyDb, T extends Versioned> extends RowWrite<TxOf<D>, T> {
  expected: number | undefined;
  within: (tx: TxOf<D>) => Promise<void>;
  absent: 'first write' | (() => HttpProblem);
  check?: (current: VersionedRow<T>) => void;
  change: (current: VersionedRow<T> | undefined, tx: TxOf<D>) => Change<T> | Promise<Change<T>>;
}

export async function versionedIn<D extends AnyDb, T extends Versioned>(
  tx: TxOf<D>,
  write: VersionedWrite<D, T>,
): Promise<VersionedRow<T> | undefined> {
  await write.within(tx);
  const [current] = (await lockRows(tx, write.table, write.row)) as VersionedRow<T>[];
  if (!current && write.absent !== 'first write') throw write.absent();
  if (current) write.check?.(current);
  const currentVersion = current?.version ?? 0;
  if (write.expected !== undefined && write.expected !== currentVersion) {
    throw conflict(
      `Version ${write.expected} is stale: ${write.words.is} at version ${currentVersion}; reload and retry`,
      { currentVersion, conflicts: ['version'] },
    );
  }
  return writeLocked(tx, { ...write, current, change: await write.change(current, tx) });
}

export const versionedWrite = <D extends AnyDb, T extends Versioned>(
  db: D,
  write: VersionedWrite<D, T>,
): Promise<VersionedRow<T> | undefined> => atomically(db, (tx) => versionedIn<D, T>(tx, write));

type Receipts = PgTable & {
  principalId: AnyPgColumn;
  key: AnyPgColumn;
  requestHash: AnyPgColumn;
  result: AnyPgColumn;
};

export interface Claim<T extends Receipts, R> {
  table: T;
  principalId: string;
  key: string;
  requestHash: string;
  different: (stored: R) => HttpProblem;
}

const claimed = <T extends Receipts>(table: T, principalId: string, key: string) =>
  and(eq(table.principalId, principalId), eq(table.key, key));

export async function once<X extends AnyDb, T extends Receipts, R extends object>(
  tx: X,
  claim: Claim<T, R>,
  run: () => Promise<R>,
): Promise<{ replayed: boolean; result: R }> {
  const { table, principalId, key, requestHash } = claim;
  await insertIfAbsent(tx, table, { principalId, key, requestHash } as Insert<T>);
  const [row] = (await lockRows(tx, table, claimed(table, principalId, key))) as {
    requestHash: string;
    result: R | null;
  }[];
  if (row && row.result !== null) {
    if (row.requestHash !== requestHash) throw claim.different(row.result);
    return { replayed: true, result: row.result };
  }
  const result = await run();
  await tx
    .update(table as PgTable)
    .set({ requestHash, result } as Partial<Insert<PgTable>>)
    .where(claimed(table, principalId, key));
  return { replayed: false, result };
}

export async function receiptOf<T extends Receipts, R>(
  db: AnyDb,
  table: T,
  principalId: string,
  key: string,
): Promise<R | undefined> {
  const [row] = (await db
    .select()
    .from(table as PgTable)
    .where(claimed(table, principalId, key))) as { result: R | null }[];
  return row?.result ?? undefined;
}
