import {
  ImageGenerationAttempt,
  ImageGenerationLimit,
  type ImageGenerationProvider,
  type RecordImageGenerationAttemptBody,
  type RecordImageGenerationLimitBody,
} from '@my-home/shared';
import { randomUUID } from 'node:crypto';
import { and, desc, eq, gte, lt } from 'drizzle-orm';
import type { z } from 'zod';
import type { ResolvedActor } from '../core/actor';
import { atomically, insertIfAbsent } from '../write';
import type { Db } from './types';
import {
  imageGenerationAttempts,
  imageGenerationLimit,
  type ImageGenerationAttemptRow,
} from './media-schema';

type LimitBody = z.output<typeof RecordImageGenerationLimitBody>;
type AttemptBody = z.output<typeof RecordImageGenerationAttemptBody>;
type Who = Pick<ResolvedActor, 'actor' | 'username'>;

const iso = (date: Date | null) => (date ? date.toISOString() : null);

export function imageGenerationStore(db: Db) {
  const toLimit = (
    provider: ImageGenerationProvider,
    row: typeof imageGenerationLimit.$inferSelect | undefined,
    now: Date,
  ): ImageGenerationLimit =>
    ImageGenerationLimit.parse({
      provider,
      blocked: row !== undefined && row.blockedUntil.getTime() > now.getTime(),
      blockedUntil: iso(row?.blockedUntil ?? null),
      estimated: row?.estimated ?? false,
      message: row?.message ?? '',
      recordedBy: row?.recordedBy ?? null,
      recordedAt: iso(row?.recordedAt ?? null),
    });

  const toAttempt = (row: ImageGenerationAttemptRow): ImageGenerationAttempt =>
    ImageGenerationAttempt.parse({
      id: row.id,
      provider: row.provider,
      skill: row.skill,
      outcome: row.outcome,
      generatedImageId: row.generatedImageId,
      actor: row.actor,
      at: row.at.toISOString(),
    });

  const limit = async (provider: ImageGenerationProvider, now = new Date()) => {
    const [row] = await db
      .select()
      .from(imageGenerationLimit)
      .where(eq(imageGenerationLimit.provider, provider));
    return toLimit(provider, row, now);
  };

  return {
    limit,

    async recordLimit(body: LimitBody, who: Who, now = new Date()) {
      const blockedUntil = new Date(body.blockedUntil);
      const values = {
        provider: body.provider,
        blockedUntil,
        estimated: body.estimated,
        message: body.message,
        recordedBy: who.actor,
        recordedAt: now,
      };
      await atomically(db, async (tx) => {
        const [inserted] = await insertIfAbsent(tx, imageGenerationLimit, values);
        if (inserted) return;
        await tx
          .update(imageGenerationLimit)
          .set(values)
          .where(
            and(
              eq(imageGenerationLimit.provider, body.provider),
              lt(imageGenerationLimit.blockedUntil, blockedUntil),
            ),
          );
      });
      return limit(body.provider, now);
    },

    async clearLimit(provider: ImageGenerationProvider, now = new Date()) {
      await db.delete(imageGenerationLimit).where(eq(imageGenerationLimit.provider, provider));
      return limit(provider, now);
    },

    async recordAttempt(body: AttemptBody, who: Who): Promise<ImageGenerationAttempt> {
      const rows = await db
        .insert(imageGenerationAttempts)
        .values({
          id: randomUUID(),
          provider: body.provider,
          skill: body.skill,
          outcome: body.outcome,
          generatedImageId: body.generatedImageId ?? null,
          actor: who.actor,
        })
        .returning();
      const [attempt] = rows.map(toAttempt);
      if (!attempt) throw new Error('The attempt was not recorded');
      return attempt;
    },

    async attempts(provider: ImageGenerationProvider, since: Date) {
      const rows = await db
        .select()
        .from(imageGenerationAttempts)
        .where(
          and(
            eq(imageGenerationAttempts.provider, provider),
            gte(imageGenerationAttempts.at, since),
          ),
        )
        .orderBy(desc(imageGenerationAttempts.at), desc(imageGenerationAttempts.id));
      return { items: rows.map(toAttempt), total: rows.length, since: since.toISOString() };
    },
  };
}
