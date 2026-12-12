import { Note, UpdateNoteBody } from '@my-home/shared';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { notesApi, request, sent } from './index';

const id = '00000000-0000-4000-8000-000000000001';

const note = {
  id,
  subject: { kind: 'type', id: 'bed' },
  homeId: null,
  body: 'new',
  createdBy: 'owner',
  updatedBy: 'owner',
  createdAt: '2026-12-12T10:00:00.000Z',
  updatedAt: '2026-12-12T10:00:00.000Z',
};

describe('request', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('promises nothing without a schema, and the parsed answer with one', () => {
    const removing = () => request('DELETE', '/x', undefined);
    const posting = () => request('POST', '/x', undefined);
    const reading = () => request('GET', '/x', Note);
    expectTypeOf(removing).returns.toEqualTypeOf<Promise<void>>();
    expectTypeOf(posting).returns.toEqualTypeOf<Promise<void>>();
    expectTypeOf(reading).returns.toEqualTypeOf<Promise<Note>>();
    expectTypeOf<Promise<void>>().not.toExtend<Promise<Note>>();
    expectTypeOf<undefined>().not.toExtend<Parameters<typeof request<Note>>[2]>();
  });

  it('sends a body only with a write, typed by its shared schema', () => {
    expectTypeOf<
      Parameters<typeof sent<typeof UpdateNoteBody>>[1]
    >().toEqualTypeOf<UpdateNoteBody>();
    expectTypeOf<{ body: 'x' }>().not.toExtend<Parameters<typeof request<Note>>[3]>();
  });

  it('refuses a body its schema rejects before anything is sent', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(notesApi.update(id, '')).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends the body as it was given and parses the answer', async () => {
    const fetch = vi.fn(
      async (_url: string, _init: RequestInit) =>
        new Response(JSON.stringify(note), { headers: { 'content-type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(notesApi.update(id, 'new')).resolves.toMatchObject({ id, body: 'new' });
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({ body: 'new' }),
      headers: { 'content-type': 'application/json' },
    });
  });
});
