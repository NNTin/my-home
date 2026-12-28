import { HomeId } from '@my-home/shared';
import { DiagnosticsKind, DiagnosticsMeta } from '@my-home/shared/diagnostics';
import { customType, index, integer, pgSchema, text, timestamp } from 'drizzle-orm/pg-core';
import { columnsOf } from './columns';

export const DIAGNOSTICS_SCHEMA = 'diagnostics';
export const diagnostics = pgSchema(DIAGNOSTICS_SCHEMA);

const bytea = customType<{ data: Buffer; driverData: Uint8Array }>({
  dataType: () => 'bytea',
  fromDriver: (value) => Buffer.from(value.buffer, value.byteOffset, value.byteLength),
});

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

const runColumns = columnsOf('diagnostics.runs');

export const runs = diagnostics.table(
  'runs',
  {
    id: text('id').primaryKey(),
    homeId: runColumns.textOf('home_id', HomeId).notNull(),
    kind: runColumns.textOf('kind', DiagnosticsKind).notNull(),
    meta: runColumns.jsonbOf('meta', DiagnosticsMeta).notNull(),
    byteSize: integer('byte_size').notNull(),
    sha256: text('sha256').notNull(),
    uploadedBy: text('uploaded_by').notNull(),
    receivedAt: timestamptz('received_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at').notNull(),
  },
  (t) => [
    index('runs_home_received_idx').on(t.homeId, t.receivedAt),
    index('runs_expires_idx').on(t.expiresAt),
  ],
);
export type RunRow = typeof runs.$inferSelect;

export const runBlobs = diagnostics.table('run_blobs', {
  runId: text('run_id')
    .primaryKey()
    .references(() => runs.id, { onDelete: 'cascade' }),
  data: bytea('data').notNull(),
});
