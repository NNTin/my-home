import type { HomeId } from '@my-home/shared';
import type { DiagnosticsMeta, DiagnosticsRun } from '@my-home/shared/diagnostics';
import { createHash, randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, lte } from 'drizzle-orm';
import { atomically } from '../write';
import { runBlobs, runs, type RunRow } from './diagnostics-schema';
import { homes } from './schema';
import type { Db } from './types';

export interface DiagnosticsLimitsConfig {
  retentionDays: number;
  mostRuns: number;
  now?: () => Date;
}

const DAY_MS = 86_400_000;

const runOf = (row: RunRow): DiagnosticsRun => ({
  ...row.meta,
  id: row.id,
  homeId: row.homeId,
  byteSize: row.byteSize,
  receivedAt: row.receivedAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
});

export function diagnosticsStore(db: Db, limits: DiagnosticsLimitsConfig) {
  const now = limits.now ?? (() => new Date());

  const purgeExpired = (tx: Db) => tx.delete(runs).where(lte(runs.expiresAt, now()));

  return {
    async homeExists(homeId: HomeId): Promise<boolean> {
      const rows = await db.select({ id: homes.id }).from(homes).where(eq(homes.id, homeId));
      return rows.length > 0;
    },

    async create(
      homeId: HomeId,
      meta: DiagnosticsMeta,
      bytes: Buffer,
      uploadedBy: string,
    ): Promise<DiagnosticsRun> {
      return atomically(db, async (tx) => {
        await purgeExpired(tx);
        const receivedAt = now();
        const [row] = await tx
          .insert(runs)
          .values({
            id: randomUUID(),
            homeId,
            kind: meta.kind,
            meta,
            byteSize: bytes.byteLength,
            sha256: createHash('sha256').update(bytes).digest('hex'),
            uploadedBy,
            receivedAt,
            expiresAt: new Date(receivedAt.getTime() + limits.retentionDays * DAY_MS),
          })
          .returning();
        if (!row) throw new Error('the diagnostics run was not stored');
        await tx.insert(runBlobs).values({ runId: row.id, data: bytes });
        const kept = await tx
          .select({ id: runs.id })
          .from(runs)
          .where(eq(runs.homeId, homeId))
          .orderBy(desc(runs.receivedAt), desc(runs.id));
        const over = kept.slice(limits.mostRuns).map(({ id }) => id);
        if (over.length > 0) await tx.delete(runs).where(inArray(runs.id, over));
        return runOf(row);
      });
    },

    async list(homeId: HomeId): Promise<DiagnosticsRun[]> {
      await purgeExpired(db);
      const rows = await db
        .select()
        .from(runs)
        .where(eq(runs.homeId, homeId))
        .orderBy(desc(runs.receivedAt), desc(runs.id));
      return rows.map(runOf);
    },

    async read(homeId: HomeId, id: string): Promise<{ run: DiagnosticsRun; data: Buffer } | null> {
      await purgeExpired(db);
      const [row] = await db
        .select({ run: runs, data: runBlobs.data })
        .from(runs)
        .innerJoin(runBlobs, eq(runBlobs.runId, runs.id))
        .where(and(eq(runs.homeId, homeId), eq(runs.id, id)));
      return row ? { run: runOf(row.run), data: row.data } : null;
    },
  };
}
