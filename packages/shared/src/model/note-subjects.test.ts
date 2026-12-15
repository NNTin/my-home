import { describe, expect, expectTypeOf, it } from 'vitest';
import { HomeId, OpeningId, PlacementId, UseId } from './home-model';
import { subjectOf, SubjectQuery } from './subjects';
import { CreateNoteBody, ListNotesQuery, Note } from './userdata';

const use = { kind: 'use', id: 'souterrain-kitchen-window' } as const;
const type = { kind: 'type', id: 'window.casement' } as const;
const note = {
  id: '00000000-0000-4000-8000-000000000001',
  body: 'Measured',
  createdBy: 'owner',
  updatedBy: 'owner',
  createdAt: '2026-12-15T10:00:00.000Z',
  updatedAt: '2026-12-15T10:00:00.000Z',
} as const;

describe('a note and its subject', () => {
  it('needs a home for a use and none for a type, on the wire', () => {
    expect(CreateNoteBody.safeParse({ subject: use, homeId: 'mock-home', body: 'x' }).success).toBe(
      true,
    );
    expect(CreateNoteBody.safeParse({ subject: type, body: 'x' }).success).toBe(true);
    expect(CreateNoteBody.safeParse({ subject: type, homeId: null, body: 'x' }).success).toBe(true);
    expect(CreateNoteBody.safeParse({ subject: use, body: 'x' }).success).toBe(false);
    expect(CreateNoteBody.safeParse({ subject: use, homeId: null, body: 'x' }).success).toBe(false);
    expect(
      CreateNoteBody.safeParse({ subject: type, homeId: 'mock-home', body: 'x' }).success,
    ).toBe(false);
    expect(Note.safeParse({ ...note, subject: use, homeId: 'mock-home' }).success).toBe(true);
    expect(Note.safeParse({ ...note, subject: type, homeId: null }).success).toBe(true);
    expect(Note.safeParse({ ...note, subject: use, homeId: null }).success).toBe(false);
    expect(Note.safeParse({ ...note, subject: type, homeId: 'mock-home' }).success).toBe(false);
  });

  it('is listed for a use only in its home, and for a type anywhere', () => {
    expect(ListNotesQuery.safeParse({ subject: 'use:souterrain-kitchen-window' }).success).toBe(
      false,
    );
    expect(
      ListNotesQuery.safeParse({ subject: 'use:souterrain-kitchen-window', homeId: 'mock-home' })
        .success,
    ).toBe(true);
    expect(ListNotesQuery.safeParse({ subject: 'type:window.casement' }).success).toBe(true);
    expect(SubjectQuery.safeParse('room:kitchen').success).toBe(false);
    expect(subjectOf('use', 'w1')).toEqual({ kind: 'use', id: 'w1' });
  });

  it('cannot be written for a use without a home', () => {
    expectTypeOf({ subject: use, homeId: 'mock-home', body: 'x' }).toExtend<CreateNoteBody>();
    expectTypeOf({ subject: type, body: 'x' }).toExtend<CreateNoteBody>();
    expectTypeOf({ subject: use, body: 'x' }).not.toExtend<CreateNoteBody>();
    expectTypeOf({ subject: type, homeId: 'mock-home', body: 'x' }).not.toExtend<CreateNoteBody>();
    expectTypeOf<{ homeId: null; subject: { kind: 'use'; id: UseId } }>().not.toExtend<Note>();
    expectTypeOf<{ homeId: HomeId; subject: { kind: 'use'; id: UseId } }>().not.toExtend<
      Extract<Note, { homeId: null }>
    >();
  });

  it('is a use that a placement or an opening is, and not the other way round', () => {
    expectTypeOf<PlacementId>().toExtend<UseId>();
    expectTypeOf<OpeningId>().toExtend<UseId>();
    expectTypeOf<UseId>().not.toExtend<PlacementId>();
    expectTypeOf<PlacementId>().not.toExtend<OpeningId>();
    expect(PlacementId.parse('souterrain-bed-1')).toBe('souterrain-bed-1');
  });
});
