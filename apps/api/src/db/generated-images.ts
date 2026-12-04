import type { HomeId } from '@my-home/shared';
import { randomUUID } from 'node:crypto';
import {
  GeneratedImage,
  ImageGenerationAttempt,
  ImageGenerationLimit,
  type CreateGeneratedImageMeta,
  type GeneratedImageSource,
  type GeneratedImageSourceRef,
  type ImageGenerationProvider,
  type ListGeneratedImagesQuery,
  type RecordImageGenerationAttemptBody,
  type RecordImageGenerationLimitBody,
  type Subject,
  type UpdateGeneratedImageBody,
} from '@my-home/shared';
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { ResolvedActor } from '../core/actor';
import { atomically, insertIfAbsent } from '../write';
import type { ProcessedImage } from '../photos/image';
import type { Db } from './types';
import type { Tx } from './history';
import {
  generatedImageBlobs,
  generatedImages,
  generatedImageSources,
  generatedImageSubjects,
  generatedImageThumbnails,
  imageGenerationAttempts,
  imageGenerationLimit,
  photos,
  type GeneratedImageRow,
  type ImageGenerationAttemptRow,
} from './media-schema';
import { subjectResolver } from './subjects';

type CreateMeta = z.output<typeof CreateGeneratedImageMeta>;
type UpdateBody = z.output<typeof UpdateGeneratedImageBody>;
type ListQuery = z.output<typeof ListGeneratedImagesQuery>;
type LimitBody = z.output<typeof RecordImageGenerationLimitBody>;
type AttemptBody = z.output<typeof RecordImageGenerationAttemptBody>;
type Who = Pick<ResolvedActor, 'actor' | 'username'>;

const DAY_MS = 24 * 60 * 60 * 1000;
const iso = (date: Date | null) => (date ? date.toISOString() : null);
const sourceKey = (source: Pick<GeneratedImageSource, 'kind' | 'id'>) =>
  `${source.kind}:${source.id}`;

export type GeneratedPurgeResult = 'purged' | 'not-in-trash' | 'not-found';
export type CreateGeneratedResult =
  | { status: 'created'; image: GeneratedImage }
  | { status: 'exists' }
  | { status: 'unknown-source'; source: GeneratedImageSource }
  | { status: 'unknown-supersedes' };

export function generatedImageStore(db: Db, options: { retentionDays: number }) {
  const retentionMs = options.retentionDays * DAY_MS;
  const purgeAt = (deletedAt: Date | null) =>
    deletedAt ? new Date(deletedAt.getTime() + retentionMs).toISOString() : null;

  const sourceStates = async (source: Db | Tx, sources: GeneratedImageSource[], homeId: HomeId) => {
    const states = new Map<string, 'current' | 'deleted'>();
    const idsOf = (kind: GeneratedImageSource['kind']) => [
      ...new Set(sources.filter((s) => s.kind === kind).map((s) => s.id)),
    ];
    const photoIds = idsOf('photo');
    if (photoIds.length > 0) {
      const rows = await source
        .select({ id: photos.id, deletedAt: photos.deletedAt })
        .from(photos)
        .where(and(inArray(photos.id, photoIds), eq(photos.homeId, homeId)));
      for (const row of rows) states.set(`photo:${row.id}`, row.deletedAt ? 'deleted' : 'current');
    }
    const generatedIds = idsOf('generated');
    if (generatedIds.length > 0) {
      const rows = await source
        .select({ id: generatedImages.id, deletedAt: generatedImages.deletedAt })
        .from(generatedImages)
        .where(and(inArray(generatedImages.id, generatedIds), eq(generatedImages.homeId, homeId)));
      for (const row of rows) {
        states.set(`generated:${row.id}`, row.deletedAt ? 'deleted' : 'current');
      }
    }
    return states;
  };

  const toImages = async (rows: GeneratedImageRow[]): Promise<GeneratedImage[]> => {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const sourceRows = await db
      .select()
      .from(generatedImageSources)
      .where(inArray(generatedImageSources.generatedImageId, ids))
      .orderBy(asc(generatedImageSources.generatedImageId), asc(generatedImageSources.ordinal));
    const subjectRows = await db
      .select()
      .from(generatedImageSubjects)
      .where(inArray(generatedImageSubjects.generatedImageId, ids))
      .orderBy(
        asc(generatedImageSubjects.createdAt),
        asc(generatedImageSubjects.subjectKind),
        asc(generatedImageSubjects.subjectId),
      );
    const resolver = subjectResolver(db);
    const sourcesOf = (id: string) =>
      sourceRows
        .filter((s) => s.generatedImageId === id)
        .map((s): GeneratedImageSource => ({ kind: s.sourceKind, id: s.sourceId, role: s.role }));
    const statesByHome = new Map<string, Map<string, 'current' | 'deleted'>>();
    for (const homeId of new Set(rows.map((r) => r.homeId))) {
      const ofHome = rows.filter((r) => r.homeId === homeId).flatMap((r) => sourcesOf(r.id));
      statesByHome.set(homeId, await sourceStates(db, ofHome, homeId));
    }
    return Promise.all(
      rows.map(async (row) => {
        const sources = sourcesOf(row.id);
        const states = statesByHome.get(row.homeId)!;
        const subjects = subjectRows
          .filter((s) => s.generatedImageId === row.id)
          .map((s): Subject => ({ kind: s.subjectKind, id: s.subjectId }));
        return GeneratedImage.parse({
          id: row.id,
          homeId: row.homeId,
          kind: row.kind,
          status: row.status,
          generator: row.generator,
          prompt: row.prompt,
          template: row.template,
          model: row.model,
          generatorVersion: row.generatorVersion,
          params: row.params,
          actor: row.actor,
          actorName: row.actorName,
          note: row.note,
          tags: row.tags,
          supersedesId: row.supersedesId,
          sources: sources.map((s): GeneratedImageSourceRef => ({
            ...s,
            status: states.get(sourceKey(s)) ?? 'missing',
          })),
          subjects: await resolver.refs(row.homeId, subjects),
          image: {
            contentType: row.contentType,
            width: row.width,
            height: row.height,
            byteSize: row.byteSize,
          },
          thumbnail: {
            contentType: row.thumbnailContentType,
            width: row.thumbnailWidth,
            height: row.thumbnailHeight,
            byteSize: row.thumbnailByteSize,
          },
          sha256: row.sha256,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
          deletedAt: iso(row.deletedAt),
          purgeAt: purgeAt(row.deletedAt),
        });
      }),
    );
  };
  const one = async (row: GeneratedImageRow | undefined) => row && (await toImages([row]))[0];

  const link = async (tx: Db | Tx, id: string, subjects: Subject[]) => {
    if (subjects.length === 0) return;
    await insertIfAbsent(
      tx,
      generatedImageSubjects,
      subjects.map((s) => ({ generatedImageId: id, subjectKind: s.kind, subjectId: s.id })),
    );
  };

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

  return {
    async create(
      homeId: HomeId,
      meta: CreateMeta,
      processed: ProcessedImage,
      who: Who,
    ): Promise<CreateGeneratedResult> {
      const id = meta.id ?? `ai-${randomUUID()}`;
      const result = await atomically(db, async (tx) => {
        const states = await sourceStates(tx, meta.sources, homeId);
        const unknown = meta.sources.find((s) => !states.has(sourceKey(s)));
        if (unknown) return { status: 'unknown-source', source: unknown } as const;
        if (meta.supersedesId) {
          const [superseded] = await tx
            .select({ id: generatedImages.id })
            .from(generatedImages)
            .where(
              and(eq(generatedImages.id, meta.supersedesId), eq(generatedImages.homeId, homeId)),
            );
          if (!superseded) return { status: 'unknown-supersedes' } as const;
        }
        const [inserted] = await insertIfAbsent(tx, generatedImages, {
          id,
          homeId,
          kind: meta.kind,
          generator: meta.generator,
          prompt: meta.prompt,
          template: meta.template ?? null,
          model: meta.model ?? null,
          generatorVersion: meta.generatorVersion ?? null,
          params: meta.params,
          actor: who.actor,
          actorName: who.username,
          note: meta.note,
          tags: meta.tags,
          supersedesId: meta.supersedesId ?? null,
          contentType: processed.image.contentType,
          width: processed.image.width,
          height: processed.image.height,
          byteSize: processed.image.data.byteLength,
          thumbnailContentType: processed.thumbnail.contentType,
          thumbnailWidth: processed.thumbnail.width,
          thumbnailHeight: processed.thumbnail.height,
          thumbnailByteSize: processed.thumbnail.data.byteLength,
          sha256: processed.sha256,
        });
        if (!inserted) return { status: 'exists' } as const;
        await tx
          .insert(generatedImageBlobs)
          .values({ generatedImageId: id, data: processed.image.data });
        await tx
          .insert(generatedImageThumbnails)
          .values({ generatedImageId: id, data: processed.thumbnail.data });
        if (meta.sources.length > 0) {
          await tx.insert(generatedImageSources).values(
            meta.sources.map((s, ordinal) => ({
              generatedImageId: id,
              ordinal,
              sourceKind: s.kind,
              sourceId: s.id,
              role: s.role,
            })),
          );
        }
        await link(tx, id, meta.subjects ?? []);
        return { status: 'created', row: inserted } as const;
      });
      if (result.status !== 'created') return result;
      return { status: 'created', image: (await one(result.row))! };
    },

    async list(
      homeId: HomeId,
      query: ListQuery,
    ): Promise<{ items: GeneratedImage[]; total: number }> {
      const where = and(
        eq(generatedImages.homeId, homeId),
        isNull(generatedImages.deletedAt),
        query.kind === undefined ? undefined : eq(generatedImages.kind, query.kind),
        query.status === undefined ? undefined : eq(generatedImages.status, query.status),
        query.since === undefined
          ? undefined
          : gte(generatedImages.createdAt, new Date(query.since)),
        query.source === undefined
          ? undefined
          : inArray(
              generatedImages.id,
              db
                .select({ id: generatedImageSources.generatedImageId })
                .from(generatedImageSources)
                .where(
                  and(
                    eq(generatedImageSources.sourceKind, query.source.kind),
                    eq(generatedImageSources.sourceId, query.source.id),
                  ),
                ),
            ),
        query.subject === undefined
          ? undefined
          : inArray(
              generatedImages.id,
              db
                .select({ id: generatedImageSubjects.generatedImageId })
                .from(generatedImageSubjects)
                .where(
                  and(
                    eq(generatedImageSubjects.subjectKind, query.subject.kind),
                    eq(generatedImageSubjects.subjectId, query.subject.id),
                  ),
                ),
            ),
      );
      const [total] = await db.select({ value: count() }).from(generatedImages).where(where);
      const rows = await db
        .select()
        .from(generatedImages)
        .where(where)
        .orderBy(desc(generatedImages.createdAt), desc(generatedImages.id))
        .limit(query.limit)
        .offset(query.offset);
      return { items: await toImages(rows), total: total?.value ?? 0 };
    },

    async get(id: string): Promise<GeneratedImage | undefined> {
      const [row] = await db.select().from(generatedImages).where(eq(generatedImages.id, id));
      return one(row);
    },

    async image(id: string, kind: 'image' | 'thumbnail') {
      const table = kind === 'image' ? generatedImageBlobs : generatedImageThumbnails;
      const [row] = await db
        .select({
          data: table.data,
          contentType:
            kind === 'image' ? generatedImages.contentType : generatedImages.thumbnailContentType,
          sha256: generatedImages.sha256,
        })
        .from(table)
        .innerJoin(generatedImages, eq(generatedImages.id, table.generatedImageId))
        .where(eq(table.generatedImageId, id));
      return row;
    },

    async texture(id: string) {
      const [row] = await db
        .select({
          data: generatedImageBlobs.data,
          contentType: generatedImages.contentType,
          sha256: generatedImages.sha256,
        })
        .from(generatedImageBlobs)
        .innerJoin(generatedImages, eq(generatedImages.id, generatedImageBlobs.generatedImageId))
        .where(
          and(
            eq(generatedImages.id, id),
            eq(generatedImages.kind, 'texture'),
            eq(generatedImages.status, 'approved'),
            isNull(generatedImages.deletedAt),
          ),
        );
      return row;
    },

    async update(id: string, body: UpdateBody): Promise<GeneratedImage | undefined> {
      const row = await atomically(db, async (tx) => {
        const [updated] = await tx
          .update(generatedImages)
          .set({
            ...(body.note !== undefined && { note: body.note }),
            ...(body.tags !== undefined && { tags: body.tags }),
            ...(body.status !== undefined && { status: body.status }),
            updatedAt: new Date(),
          })
          .where(eq(generatedImages.id, id))
          .returning();
        if (updated && body.subjects !== undefined) {
          await tx
            .delete(generatedImageSubjects)
            .where(eq(generatedImageSubjects.generatedImageId, id));
          await link(tx, id, body.subjects);
        }
        return updated;
      });
      return one(row);
    },

    async softDelete(id: string): Promise<GeneratedImage | undefined> {
      const [row] = await db
        .update(generatedImages)
        .set({ deletedAt: sql`coalesce(${generatedImages.deletedAt}, now())` })
        .where(eq(generatedImages.id, id))
        .returning();
      return one(row);
    },

    async restore(id: string): Promise<GeneratedImage | undefined> {
      const [row] = await db
        .update(generatedImages)
        .set({ deletedAt: null })
        .where(eq(generatedImages.id, id))
        .returning();
      return one(row);
    },

    async purge(id: string): Promise<GeneratedPurgeResult> {
      const rows = await db
        .delete(generatedImages)
        .where(and(eq(generatedImages.id, id), isNotNull(generatedImages.deletedAt)))
        .returning({ id: generatedImages.id });
      if (rows.length > 0) return 'purged';
      const [row] = await db
        .select({ id: generatedImages.id })
        .from(generatedImages)
        .where(eq(generatedImages.id, id));
      return row ? 'not-in-trash' : 'not-found';
    },

    async trash(homeId: HomeId): Promise<GeneratedImage[]> {
      const rows = await db
        .select()
        .from(generatedImages)
        .where(and(eq(generatedImages.homeId, homeId), isNotNull(generatedImages.deletedAt)))
        .orderBy(desc(generatedImages.deletedAt), desc(generatedImages.id));
      return toImages(rows);
    },

    async emptyTrash(homeId: HomeId): Promise<number> {
      const rows = await db
        .delete(generatedImages)
        .where(and(eq(generatedImages.homeId, homeId), isNotNull(generatedImages.deletedAt)))
        .returning({ id: generatedImages.id });
      return rows.length;
    },

    async purgeExpired(now = new Date()): Promise<number> {
      const rows = await db
        .delete(generatedImages)
        .where(lt(generatedImages.deletedAt, new Date(now.getTime() - retentionMs)))
        .returning({ id: generatedImages.id });
      return rows.length;
    },

    async countsByPhoto(photoIds: string[]): Promise<Map<string, number>> {
      const counts = new Map<string, number>();
      if (photoIds.length === 0) return counts;
      const rows = await db
        .select({
          id: generatedImageSources.sourceId,
          value: sql<number>`count(distinct ${generatedImages.id})::int`,
        })
        .from(generatedImageSources)
        .innerJoin(generatedImages, eq(generatedImages.id, generatedImageSources.generatedImageId))
        .where(
          and(
            eq(generatedImageSources.sourceKind, 'photo'),
            inArray(generatedImageSources.sourceId, photoIds),
            isNull(generatedImages.deletedAt),
          ),
        )
        .groupBy(generatedImageSources.sourceId);
      for (const row of rows) counts.set(row.id, row.value);
      return counts;
    },

    async limit(provider: ImageGenerationProvider, now = new Date()) {
      const [row] = await db
        .select()
        .from(imageGenerationLimit)
        .where(eq(imageGenerationLimit.provider, provider));
      return toLimit(provider, row, now);
    },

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
      return this.limit(body.provider, now);
    },

    async clearLimit(provider: ImageGenerationProvider, now = new Date()) {
      await db.delete(imageGenerationLimit).where(eq(imageGenerationLimit.provider, provider));
      return this.limit(provider, now);
    },

    async recordAttempt(body: AttemptBody, who: Who): Promise<ImageGenerationAttempt> {
      const [row] = await db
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
      return toAttempt(row!);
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
export type GeneratedImageStore = ReturnType<typeof generatedImageStore>;
