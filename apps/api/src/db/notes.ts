import type { HomeId } from '@my-home/shared';
import { randomUUID } from 'node:crypto';
import {
  subjectTypeName,
  Note,
  type CreateNoteBody,
  type Subject,
  type UpdateNoteBody,
} from '@my-home/shared';
import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { ResolvedActor } from '../core/actor';
import { notFound, refused } from '../core/errors';
import type { Db } from './types';
import { homes } from './schema';
import { subjectResolver } from './subjects';
import { notes, type NoteRow } from './userdata-schema';

const toNote = (row: NoteRow): Note =>
  Note.parse({
    id: row.id,
    homeId: row.homeId,
    subject: { kind: row.subjectKind, id: row.subjectId },
    body: row.body,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });

export function noteStore(db: Db) {
  const scope = (subject: Subject, homeId: HomeId | null | undefined) => {
    if (subject.kind === 'type') {
      if (homeId != null) {
        throw refused('invalid', 'A type note is environment-wide: leave out homeId', [
          { path: 'homeId', message: 'Not allowed for a type subject' },
        ]);
      }
      return null;
    }
    if (homeId == null) {
      throw refused('invalid', 'A use note needs its homeId', [
        { path: 'homeId', message: 'Required for a use subject' },
      ]);
    }
    return homeId;
  };

  const active = (id: string) => and(eq(notes.id, id), isNull(notes.deletedAt));

  return {
    async list(subject: Subject, homeId: HomeId | undefined): Promise<Note[]> {
      const home = subject.kind === 'type' ? null : scope(subject, homeId);
      const rows = await db
        .select()
        .from(notes)
        .where(
          and(
            eq(notes.subjectKind, subject.kind),
            eq(notes.subjectId, subject.id),
            home === null ? isNull(notes.homeId) : eq(notes.homeId, home),
            isNull(notes.deletedAt),
          ),
        )
        .orderBy(asc(notes.createdAt), asc(notes.id));
      return rows.map(toNote);
    },

    async ofHome(homeId: HomeId): Promise<Note[]> {
      const rows = await db
        .select()
        .from(notes)
        .where(and(or(eq(notes.homeId, homeId), isNull(notes.homeId)), isNull(notes.deletedAt)))
        .orderBy(asc(notes.createdAt), asc(notes.id));
      return rows.map(toNote);
    },

    async create(body: z.output<typeof CreateNoteBody>, actor: ResolvedActor): Promise<Note> {
      const homeId = scope(body.subject, body.homeId);
      if (body.subject.kind === 'type' && !subjectTypeName(body.subject.id)) {
        throw refused('invalid', `Type "${body.subject.id}" is not in the catalogue`, [
          { path: 'subject.id', message: 'Unknown type' },
        ]);
      }
      if (homeId !== null) {
        const [home] = await db.select({ id: homes.id }).from(homes).where(eq(homes.id, homeId));
        if (!home) throw notFound('Home', homeId);
        if (!(await subjectResolver(db).use(homeId, body.subject.id))) {
          throw notFound('Use', body.subject.id);
        }
      }
      const [row] = await db
        .insert(notes)
        .values({
          id: randomUUID(),
          homeId,
          subjectKind: body.subject.kind,
          subjectId: body.subject.id,
          body: body.body,
          createdBy: actor.actor,
          updatedBy: actor.actor,
        })
        .returning();
      return toNote(row!);
    },

    async update(
      id: string,
      body: z.output<typeof UpdateNoteBody>,
      actor: ResolvedActor,
    ): Promise<Note> {
      const [row] = await db
        .update(notes)
        .set({ body: body.body, updatedBy: actor.actor, updatedAt: sql`now()` })
        .where(active(id))
        .returning();
      if (!row) throw notFound('Note', id);
      return toNote(row);
    },

    async remove(id: string, actor: ResolvedActor): Promise<void> {
      const rows = await db
        .update(notes)
        .set({ deletedAt: sql`now()`, updatedBy: actor.actor })
        .where(active(id))
        .returning({ id: notes.id });
      if (rows.length === 0) throw notFound('Note', id);
    },
  };
}
export type NoteStore = ReturnType<typeof noteStore>;
