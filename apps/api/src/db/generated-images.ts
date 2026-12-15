import { GeneratedImageId, type HomeId, PhotoId, subjectOf } from '@my-home/shared';
import { randomUUID } from 'node:crypto';
import {
  GeneratedImage,
  generatedImageMove,
  type CreateGeneratedImageMeta,
  type GeneratedImageSource,
  type GeneratedImageSourceRef,
  type ListGeneratedImagesQuery,
  type Subject,
  type UpdateGeneratedImageBody,
} from '@my-home/shared';
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { ResolvedActor } from '../core/actor';
import { atomically, insertIfAbsent, versionedWrite } from '../write';
import { conflict, notFound } from '../core/errors';
import { sameJson } from './history';
import type { ProcessedImage } from '../photos/image';
import type { Db } from './types';
import type { Tx } from './history';
import {
  generatedImageBlobs,
  generatedImages,
  generatedImageSources,
  generatedImageSubjects,
  generatedImageThumbnails,
  photos,
  type GeneratedImageRow,
} from './media-schema';
import { imageGenerationStore } from './image-generation';
import { subjectResolver } from './subjects';

type CreateMeta = z.output<typeof CreateGeneratedImageMeta>;
type UpdateBody = z.output<typeof UpdateGeneratedImageBody>;
type ListQuery = z.output<typeof ListGeneratedImagesQuery>;
type Who = Pick<ResolvedActor, 'actor' | 'username'>;

const WORDS = { is: 'the generated image is', was: 'the generated image was' };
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
    const photoIds = idsOf('photo').flatMap((id) => PhotoId.safeParse(id).data ?? []);
    if (photoIds.length > 0) {
      const rows = await source
        .select({ id: photos.id, deletedAt: photos.deletedAt })
        .from(photos)
        .where(and(inArray(photos.id, photoIds), eq(photos.homeId, homeId)));
      for (const row of rows) states.set(`photo:${row.id}`, row.deletedAt ? 'deleted' : 'current');
    }
    const aiIds = idsOf('generated').flatMap((id) => GeneratedImageId.safeParse(id).data ?? []);
    if (aiIds.length > 0) {
      const rows = await source
        .select({ id: generatedImages.id, deletedAt: generatedImages.deletedAt })
        .from(generatedImages)
        .where(and(inArray(generatedImages.id, aiIds), eq(generatedImages.homeId, homeId)));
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
    const sourcesOf = (id: GeneratedImageId) =>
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
          .map((s) => subjectOf(s.subjectKind, s.subjectId));
        return GeneratedImage.parse({
          id: row.id,
          homeId: row.homeId,
          kind: row.kind,
          status: row.status,
          version: row.version,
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

  const link = async (tx: Db | Tx, id: GeneratedImageId, subjects: Subject[]) => {
    if (subjects.length === 0) return;
    await insertIfAbsent(
      tx,
      generatedImageSubjects,
      subjects.map((s) => ({ generatedImageId: id, subjectKind: s.kind, subjectId: s.id })),
    );
  };

  return {
    async create(
      homeId: HomeId,
      meta: CreateMeta,
      processed: ProcessedImage,
      who: Who,
    ): Promise<CreateGeneratedResult> {
      const id = meta.id ?? GeneratedImageId.parse(`ai-${randomUUID()}`);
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

    async get(id: GeneratedImageId): Promise<GeneratedImage | undefined> {
      const [row] = await db.select().from(generatedImages).where(eq(generatedImages.id, id));
      return one(row);
    },

    async image(id: GeneratedImageId, kind: 'image' | 'thumbnail') {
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

    async texture(id: GeneratedImageId) {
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

    async update(id: GeneratedImageId, body: UpdateBody): Promise<GeneratedImage | undefined> {
      const { version, subjects, ...fields } = body;
      const row = await versionedWrite(db, {
        table: generatedImages,
        row: eq(generatedImages.id, id),
        expected: version,
        words: WORDS,
        within: async () => {},
        absent: () => notFound('Generated image', id),
        check: (current) => {
          const refusal = fields.status && generatedImageMove(current, fields.status);
          if (refusal) {
            throw conflict(`Generated image "${id}": ${refusal}`, {
              currentVersion: current.version,
              conflicts: ['status'],
            });
          }
        },
        change: async (current, tx) => {
          const set = {
            ...(fields.note !== undefined &&
              fields.note !== current?.note && { note: fields.note }),
            ...(fields.tags !== undefined &&
              !sameJson(fields.tags, current?.tags) && { tags: fields.tags }),
            ...(fields.status !== undefined &&
              fields.status !== current?.status && { status: fields.status }),
          };
          if (subjects !== undefined) {
            await tx
              .delete(generatedImageSubjects)
              .where(eq(generatedImageSubjects.generatedImageId, id));
            await link(tx, id, subjects);
            return { set };
          }
          return Object.keys(set).length > 0 ? { set } : { same: true };
        },
        record: async () => {},
      });
      return one(row);
    },

    async softDelete(id: GeneratedImageId): Promise<GeneratedImage | undefined> {
      const [row] = await db
        .update(generatedImages)
        .set({
          deletedAt: sql`coalesce(${generatedImages.deletedAt}, now())`,
          version: sql`${generatedImages.version} + 1`,
        })
        .where(eq(generatedImages.id, id))
        .returning();
      return one(row);
    },

    async restore(id: GeneratedImageId): Promise<GeneratedImage | undefined> {
      const [row] = await db
        .update(generatedImages)
        .set({ deletedAt: null, version: sql`${generatedImages.version} + 1` })
        .where(eq(generatedImages.id, id))
        .returning();
      return one(row);
    },

    async purge(id: GeneratedImageId): Promise<GeneratedPurgeResult> {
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
    ...imageGenerationStore(db),
  };
}
export type GeneratedImageStore = ReturnType<typeof generatedImageStore>;
