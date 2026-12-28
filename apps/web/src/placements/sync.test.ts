import { brandTypeId, typeId } from '@my-home/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError, placementsApi, type PlacementsApi } from '../api';
import { session, sessionAnswered } from '../api/session';
import type { EditorItem } from '../editor/item';
import { fakeApi } from '../test/fakeApi';
import { nth } from '../test/nth';
import { pass, fakeTime } from '../test/time';
import { editorItem, testPlacement } from '../test/fixtures';
import {
  changedFields,
  pendingOps,
  PlacementSync,
  toEditorItem,
  type OpStore,
  type Outbox,
  type PendingOp,
} from './sync';
import { proposalEdit } from './placementEdits';
import { withParam } from '../panels/paramValue';

fakeTime();

const memoryOps = (): OpStore & { saved: PendingOp[] } => {
  const store = {
    saved: [] as PendingOp[],
    read: () => ({ ops: structuredClone(store.saved), kept: [] }),
    write: (_: string, { ops }: Outbox) => {
      store.saved = structuredClone(ops);
    },
  };
  return store;
};

const bed = testPlacement();
const chair = testPlacement({
  id: 'souterrain-chair-1',
  typeId: typeId('furniture.chair'),
  name: 'Bedroom · Chair',
  position: { x: -2, z: 1.5 },
});

function setup(
  options: {
    placements?: (typeof bed)[];
    api?: PlacementsApi;
    ops?: ReturnType<typeof memoryOps>;
  } = {},
) {
  const server = fakeApi({ placements: options.placements ?? [bed, chair] });
  const synced: [string, EditorItem | undefined][] = [];
  const states: string[] = [];
  const ops = options.ops ?? memoryOps();
  const sync = new PlacementSync({
    homeId: 'mock-home',
    api: options.api ?? placementsApi,
    ops,
    retryMs: 20,
    onChange: (s) => states.push(s.status),
    onSynced: (from, item) => synced.push([from, item]),
  });
  const writes = () =>
    server.fetch.mock.calls
      .filter(([, init]) => (init?.method ?? 'GET') !== 'GET')
      .map(
        ([url, init]) => `${init!.method} ${url.replace('/api/homes/mock-home/placements', '')}`,
      );
  return { server, sync, synced, states, ops, writes };
}

afterEach(() => {
  vi.unstubAllGlobals();
  sessionAnswered(true);
});

describe('PlacementSync', () => {
  it('turns a diff into calls: create, patch (changed fields only) and delete', async () => {
    const { server, sync, synced, writes, states } = setup();
    const items = sync.open([bed, chair]);
    expect(items).toEqual([toEditorItem(bed), toEditorItem(chair)]);

    const moved = { ...items[0]!, position: { x: -3.5, z: 2.5 }, params: { width: 1.8 } };
    const fresh = editorItem({ id: 'new-1', name: '', typeId: typeId('furniture.desk') });
    sync.edit([moved, fresh]);
    await sync.flush();

    expect(writes()).toEqual([
      'PATCH /souterrain-bed-1',
      'POST ',
      'DELETE /souterrain-chair-1?version=1',
    ]);
    const patch = server.calls('PATCH', /bed-1/)[0]![1]!.body as string;
    expect(JSON.parse(patch)).toEqual({
      version: 1,
      position: { x: -3.5, z: 2.5 },
      params: { width: 1.8 },
    });
    expect(synced).toEqual([
      ['new-1', { ...fresh, id: 'souterrain-desk-1', name: 'Bedroom · Desk' }],
    ]);
    expect(server.placements.get('souterrain-chair-1')?.trash).not.toBeNull();
    expect(sync.current.status).toBe('saved');
    expect(states).toContain('saving');

    sync.edit([moved, { ...fresh, rotationY: 1 }]);
    await sync.flush();
    expect(writes().at(-1)).toBe('PATCH /souterrain-desk-1');
    expect(sync.idle).toBe(true);
  });

  it('restores an item that comes back (an undone delete) instead of creating it again', async () => {
    const { sync, writes } = setup();
    const items = sync.open([bed, chair]);
    sync.edit([items[0]!]);
    await sync.flush();
    sync.edit(items);
    await sync.flush();
    expect(writes()).toEqual([
      'DELETE /souterrain-chair-1?version=1',
      'POST /souterrain-chair-1/restore',
    ]);
    expect(sync.current.status).toBe('saved');
  });

  it('runs one call at a time; later edits of the same item follow with the new version', async () => {
    let inFlight = 0;
    let most = 0;
    const slow =
      <A extends unknown[], R>(f: (...a: A) => Promise<R>) =>
      async (...a: A) => {
        most = Math.max(most, ++inFlight);
        await pass(5);
        try {
          return await f(...a);
        } finally {
          inFlight--;
        }
      };
    const api = {
      ...placementsApi,
      update: slow(placementsApi.update),
      create: slow(placementsApi.create),
    };
    const { sync, writes, server } = setup({ api });
    const [b] = sync.open([bed, chair]);
    sync.edit([{ ...b!, rotationY: 1 }, toEditorItem(chair)]);
    await pass(1);
    sync.edit([{ ...b!, rotationY: 2 }, toEditorItem(chair)]);
    sync.edit([
      { ...b!, rotationY: 3 },
      { ...toEditorItem(chair), rotationY: 1 },
    ]);
    await sync.flush();
    expect(most).toBe(1);
    expect(writes()).toEqual([
      'PATCH /souterrain-bed-1',
      'PATCH /souterrain-bed-1',
      'PATCH /souterrain-chair-1',
    ]);
    expect(
      server.calls('PATCH', /bed-1/).map(([, init]) => JSON.parse(init!.body as string)),
    ).toEqual([
      { version: 1, rotationY: 1 },
      { version: 2, rotationY: 3 },
    ]);
    expect(server.placements.get('souterrain-bed-1')).toMatchObject({ rotationY: 3, version: 3 });
  });

  it('retries after a 5xx or a lost connection, and is offline meanwhile', async () => {
    const { sync, server } = setup();
    const [b, c] = sync.open([bed, chair]);
    const realFetch = server.fetch.getMockImplementation()!;
    server.fetch.mockImplementationOnce(
      async () =>
        new Response(JSON.stringify({ statusCode: 503, error: 'x', message: 'down' }), {
          status: 503,
        }),
    );
    sync.edit([{ ...b!, rotationY: 1 }, c!]);
    await sync.flush();
    expect(sync.current).toMatchObject({ status: 'offline' });
    expect(sync.current.error).toMatchObject({
      sentence: 'The server could not be reached.',
      details: expect.stringMatching(/down \(503\)$/) as string,
    });
    server.fetch.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')));
    await vi.waitFor(() => expect(server.fetch.mock.calls.length).toBeGreaterThan(1));
    server.fetch.mockImplementation(realFetch);
    await vi.waitFor(() => expect(sync.current.status).toBe('saved'));
    expect(server.placements.get('souterrain-bed-1')?.rotationY).toBe(1);
  });

  it('keeps a change through an expired sign-in and a reload, and saves it once signed in again', async () => {
    const ops = memoryOps();
    const first = setup({ ops });
    const [b, c] = first.sync.open([bed, chair]);
    if (!b || !c) throw new Error('the bed and the chair did not open');
    first.server.fetch.mockImplementationOnce(async () =>
      Object.defineProperty(new Response(), 'type', { value: 'opaqueredirect' }),
    );
    first.sync.edit([{ ...b, rotationY: 1 }, c]);
    await first.sync.flush();
    expect(session.signedOut).toBe(true);
    expect(first.sync.current.status).toBe('signed-out');
    await pass(60_000);
    expect(first.writes()).toEqual(['PATCH /souterrain-bed-1']);
    expect(ops.saved.map((o) => `${o.op} ${o.id}`)).toEqual(['update souterrain-bed-1']);
    first.sync.close();

    const second = setup({ ops });
    const shown = second.sync.open([bed, chair]);
    expect(shown.find((i) => i.id === bed.id)?.rotationY).toBe(1);
    await second.sync.flush();
    expect(second.sync.current).toMatchObject({ status: 'signed-out', restored: true });
    expect(second.writes()).toEqual([]);

    sessionAnswered(true);
    await vi.waitFor(() => expect(second.sync.current.status).toBe('saved'));
    expect(second.writes()).toEqual(['PATCH /souterrain-bed-1']);
    expect(second.server.placements.get(bed.id)).toMatchObject({ rotationY: 1, version: 2 });
    expect(ops.saved).toEqual([]);
  });

  it('keeps pending changes for a reload and replays them on the server copy', async () => {
    const ops = memoryOps();
    const first = setup({ ops });
    first.server.fetch.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')));
    const [b] = first.sync.open([bed, chair]);
    const fresh = editorItem({ id: 'new-1', name: '', typeId: typeId('furniture.desk') });
    first.sync.edit([{ ...b!, rotationY: 1 }, fresh]);
    await first.sync.flush();
    first.sync.close();
    expect(ops.saved.map((o) => `${o.op} ${o.id}`)).toEqual([
      'update souterrain-bed-1',
      'create new-1',
      'delete souterrain-chair-1',
    ]);

    const second = setup({ ops });
    const shown = second.sync.open([bed, chair]);
    expect(shown.map((i) => [i.id, i.rotationY])).toEqual([
      ['souterrain-bed-1', 1],
      ['new-1', 0],
    ]);
    expect(second.sync.current.restored).toBe(true);
    await vi.waitFor(() => expect(second.sync.current.status).toBe('saved'));
    expect(second.writes()).toEqual([
      'PATCH /souterrain-bed-1',
      'POST ',
      'DELETE /souterrain-chair-1?version=1',
    ]);
    expect(ops.saved).toEqual([]);
  });

  it('drops a replayed change to an item that was changed elsewhere meanwhile', () => {
    const ops = memoryOps();
    ops.saved = [
      { op: 'update', id: bed.id, item: { ...toEditorItem(bed), rotationY: 1 }, baseVersion: 1 },
    ];
    const { sync } = setup({ ops });
    const shown = sync.open([{ ...bed, version: 2, rotationY: 2 }]);
    expect(shown[0]?.rotationY).toBe(2);
    expect(sync.current).toMatchObject({ status: 'conflict', changedElsewhere: ['Bedroom · Bed'] });
  });

  it('reloads the item on a 409 and reports "changed elsewhere"', async () => {
    const { server, sync, synced } = setup();
    const [b, c] = sync.open([bed, chair]);
    server.touch(bed.id, { rotationY: 2 });
    sync.edit([{ ...b!, position: { x: -3.2, z: 2.5 } }, c!]);
    await sync.flush();
    expect(synced).toEqual([[bed.id, { ...toEditorItem(bed), rotationY: 2 }]]);
    expect(sync.current).toMatchObject({ status: 'conflict', changedElsewhere: ['Bedroom · Bed'] });
    expect(server.placements.get(bed.id)).toMatchObject({ rotationY: 2, version: 2 });

    sync.edit([{ ...b!, rotationY: 2, position: { x: -3.2, z: 2.5 } }, c!]);
    await sync.flush();
    expect(server.placements.get(bed.id)).toMatchObject({
      position: { x: -3.2, z: 2.5 },
      version: 3,
    });
    expect(sync.current.status).toBe('saved');
  });

  it('puts a refused change back to the server copy: idle, refresh applies, nothing replayed', async () => {
    const ops = memoryOps();
    const { server, sync, synced, writes } = setup({ ops });
    const [b, c] = sync.open([bed, chair]);
    const realFetch = server.fetch.getMockImplementation()!;
    server.fetch.mockImplementationOnce(
      async () =>
        new Response(JSON.stringify({ statusCode: 422, error: 'x', message: 'too wide' }), {
          status: 422,
        }),
    );
    sync.edit([{ ...b!, params: { width: 2.2 } }, c!]);
    await sync.flush();
    server.fetch.mockImplementation(realFetch);
    expect(sync.current).toMatchObject({
      status: 'rejected',
      error: {
        sentence: 'The server refused it: too wide.',
        details: expect.stringMatching(/failed: too wide \(422\)$/) as string,
      },
    });
    expect(synced).toEqual([[bed.id, toEditorItem(bed)]]);
    expect(sync.idle).toBe(true);
    expect(ops.saved).toEqual([]);

    server.touch(chair.id, { rotationY: 1 });
    const { items } = await placementsApi.list('mock-home');
    expect(sync.refresh(items)?.find((i) => i.id === chair.id)?.rotationY).toBe(1);

    const before = writes().length;
    const again = new PlacementSync({
      homeId: 'mock-home',
      api: placementsApi,
      ops,
      onChange: () => {},
      onSynced: () => {},
    });
    again.open(items);
    await again.flush();
    expect(writes()).toHaveLength(before);
    again.close();

    sync.edit([
      { ...b!, params: { width: 2 } },
      { ...c!, rotationY: 1 },
    ]);
    await sync.flush();
    expect(sync.current.status).toBe('saved');
    expect(writes()).toEqual(['PATCH /souterrain-bed-1', 'PATCH /souterrain-bed-1']);
  });

  it('shows an item again when its delete is refused', async () => {
    const { server, sync, synced } = setup();
    const b = nth(sync.open([bed, chair]), 0);
    server.fetch.mockImplementationOnce(
      async () =>
        new Response(JSON.stringify({ statusCode: 422, error: 'x', message: 'kept' }), {
          status: 422,
        }),
    );
    sync.edit([b]);
    await sync.flush();
    expect(synced).toEqual([[chair.id, toEditorItem(chair)]]);
    expect(sync).toMatchObject({ idle: true, current: { status: 'rejected' } });
  });

  it('keeps a newer edit of an item whose older change is refused', async () => {
    let refuse = true;
    const api = {
      ...placementsApi,
      update: async (...a: Parameters<PlacementsApi['update']>) => {
        await pass(5);
        if (!refuse) return placementsApi.update(...a);
        refuse = false;
        throw new ApiRequestError('too wide', 422, undefined);
      },
    };
    const { server, sync, synced, writes } = setup({ api });
    const [b, c] = [toEditorItem(bed), toEditorItem(chair)];
    sync.open([bed, chair]);
    sync.edit([{ ...b, params: { width: 9 } }, c]);
    await pass(1);
    sync.edit([c]);
    await sync.flush();
    expect(synced).toEqual([]);
    expect(writes()).toEqual(['DELETE /souterrain-bed-1?version=1']);
    expect(server.placements.get(bed.id)?.trash).not.toBeNull();
    expect(sync.idle).toBe(true);
  });

  it('names a new item by its type when its create is answered 404', async () => {
    const { server, sync } = setup();
    const items = sync.open([bed]);
    server.fetch.mockImplementationOnce(
      async () =>
        new Response(JSON.stringify({ statusCode: 404, error: 'x', message: 'Level gone' }), {
          status: 404,
        }),
    );
    sync.edit([...items, editorItem({ id: 'new-1', name: '', typeId: typeId('furniture.desk') })]);
    await sync.flush();
    expect(sync.current).toMatchObject({ status: 'conflict', changedElsewhere: ['Desk'] });
    expect(sync.idle).toBe(true);
  });

  it('drops a refused new item', async () => {
    const { server, sync, synced } = setup();
    const items = sync.open([bed]);
    server.fetch.mockImplementationOnce(
      async () =>
        new Response(JSON.stringify({ statusCode: 400, error: 'x', message: 'Unknown type' }), {
          status: 400,
        }),
    );
    sync.edit([
      ...items,
      editorItem({ id: 'new-1', name: '', typeId: brandTypeId('furniture.piano') }),
    ]);
    await sync.flush();
    expect(synced).toEqual([['new-1', undefined]]);
    expect(sync).toMatchObject({ idle: true, current: { status: 'rejected' } });
  });

  it('takes the server copy when it stores a value differently, instead of patching forever', async () => {
    const api = {
      ...placementsApi,
      update: async (...a: Parameters<PlacementsApi['update']>) => {
        const saved = await placementsApi.update(...a);
        return { ...saved, params: { color: '#aabbcc' } };
      },
    };
    const { sync, synced, writes } = setup({ api });
    const [b, c] = sync.open([bed, chair]);
    sync.edit([{ ...b!, params: { color: '#AABBCC' } }, c!]);
    await sync.flush();
    expect(writes()).toEqual(['PATCH /souterrain-bed-1']);
    expect(synced.at(-1)?.[1]?.params).toEqual({ color: '#aabbcc' });
    expect(sync.current.status).toBe('saved');
  });

  it('lists pending ops from the known and the desired items', () => {
    const k = new Map([[bed.id, { item: toEditorItem(bed), version: 4, removed: false }]]);
    expect(pendingOps(k, new Map([[bed.id, toEditorItem(bed)]]))).toEqual([]);
    const a = { ...toEditorItem(bed), params: { width: 1.8, color: '#112233' } };
    const b = { ...a, params: { color: '#112233', width: 1.8 } };
    const known = new Map([[bed.id, { item: a, version: 1, removed: false }]]);
    expect(pendingOps(known, new Map([[bed.id, b]]))).toEqual([]);
    expect(pendingOps(k, new Map())).toEqual([{ op: 'delete', id: bed.id, baseVersion: 4 }]);
  });
});

describe('a parameter changed in the viewer', () => {
  it('becomes an update of the proposal with the params only, and a reset sends the type default', () => {
    const saved = toEditorItem(bed);
    const known = new Map([[bed.id, { item: saved, version: 3, removed: false }]]);
    const coloured = withParam(saved.typeId, saved.params, 'color', '#112233');
    if (!coloured.ok) throw new Error(coloured.reason);
    const item = { ...saved, params: coloured.params };
    const [op] = pendingOps(known, new Map([[bed.id, item]]));
    if (!op) throw new Error('Expected an update');
    expect(op).toMatchObject({ op: 'update', baseVersion: 3 });
    expect(proposalEdit(known, op)).toEqual([
      { kind: 'update', id: bed.id, body: { version: 3, params: { color: '#112233' } } },
    ]);
    const back = new Map([[bed.id, { item, version: 4, removed: false }]]);
    const reset = withParam(item.typeId, item.params, 'color', undefined);
    if (!reset.ok) throw new Error(reset.reason);
    const [undone] = pendingOps(back, new Map([[bed.id, { ...item, params: reset.params }]]));
    if (!undone) throw new Error('Expected an update');
    expect(proposalEdit(back, undone)).toEqual([
      { kind: 'update', id: bed.id, body: { version: 4, params: {} } },
    ]);
  });

  it('is refused before the draft when the type does not allow it', () => {
    expect(withParam(toEditorItem(bed).typeId, {}, 'sashes', 2)).toMatchObject({ ok: false });
  });
});

describe('mounting and elevation', () => {
  it('leaves the defaults out of the editor item and sends only what changed', () => {
    expect(toEditorItem(testPlacement())).not.toHaveProperty('mounting');
    const cabinet = toEditorItem(
      testPlacement({ typeId: typeId('kitchen.wall-cabinet'), mounting: 'wall', elevation: 1.33 }),
    );
    expect(cabinet).toMatchObject({ mounting: 'wall', elevation: 1.33 });
    const light = toEditorItem(
      testPlacement({ typeId: typeId('fixture.downlight'), mounting: 'ceiling' }),
    );
    expect(light).not.toHaveProperty('elevation');
    expect(changedFields(cabinet, { ...cabinet, elevation: 1.5 })).toEqual({ elevation: 1.5 });
    const floor: EditorItem = { ...cabinet };
    delete floor.mounting;
    delete floor.elevation;
    expect(changedFields(cabinet, floor)).toEqual({ mounting: 'floor', elevation: 0 });
  });
});
