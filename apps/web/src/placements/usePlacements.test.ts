import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROBE_PATH, session, watchSession } from '../api/session';
import { fakeApi } from '../test/fakeApi';
import { pass, fakeTime } from '../test/time';
import { editorItem, testPlacement } from '../test/fixtures';
import type { Placement } from '@my-home/shared';
import type { OpStore, Outbox, PendingOp, PlacementsClient } from './sync';
import { useOpeningOverrides } from './useOpeningOverrides';
import { usePlacements, useVisibleAgain } from './usePlacements';

fakeTime();

const memoryOps = (saved: PendingOp[] = []): OpStore => {
  let outbox = { ops: saved, kept: [] as Outbox['kept'] };
  return {
    read: () => outbox,
    write: (_, next) => {
      outbox = next;
    },
  };
};

let ops = memoryOps();
beforeEach(() => {
  ops = memoryOps();
});
afterEach(() => vi.unstubAllGlobals());

describe('usePlacements', () => {
  it('checks the returning tab’s sign-in before refreshing placements and opening overrides', async () => {
    watchSession();
    const list = () => Promise.resolve(new Response('{"items":[]}'));
    const request = vi.fn(list);
    vi.stubGlobal('fetch', request);
    const { result } = renderHook(() => {
      const visible = useVisibleAgain();
      useOpeningOverrides('mock-home', visible);
      return usePlacements('mock-home', visible, undefined, ops);
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    request.mockClear();
    request.mockResolvedValueOnce(
      Object.defineProperty(new Response(), 'type', { value: 'opaqueredirect' }),
    );
    const show = () => act(() => void document.dispatchEvent(new Event('visibilitychange')));
    show();
    expect(request).toHaveBeenCalledWith(
      PROBE_PATH,
      expect.objectContaining({ redirect: 'manual' }),
    );
    expect(request).toHaveBeenCalledOnce();
    await waitFor(() => expect(session.signedOut).toBe(true));
    expect(request).toHaveBeenCalledOnce();
    request.mockClear();
    show();
    await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
    expect(request).toHaveBeenNthCalledWith(1, PROBE_PATH, expect.anything());
    expect(request).toHaveBeenCalledWith(
      '/api/homes/mock-home/opening-overrides',
      expect.anything(),
    );
    expect(request).toHaveBeenCalledWith(
      '/api/homes/mock-home/placements?include=removed',
      expect.anything(),
    );
  });

  it('loads the placements (not the trashed ones) into the editor', async () => {
    fakeApi({
      placements: [
        testPlacement(),
        testPlacement({
          id: 'souterrain-bed-2',
          trash: { removedAt: '2026-01-02T00:00:00.000Z', purgeAt: '2026-02-01T00:00:00.000Z' },
        }),
      ],
    });
    const { result } = renderHook(() => usePlacements('mock-home', 0, undefined, ops));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.editor.items.map((i) => i.id)).toEqual(['souterrain-bed-1']);
    expect(result.current.editor.items[0]).toMatchObject({
      name: 'Bedroom · Bed',
      roomId: 'souterrain-bedroom',
    });
    expect(result.current.syncState.status).toBe('saved');
  });

  it('saves an edit and takes the stable id and name the server gives a new item', async () => {
    const api = fakeApi();
    const { result } = renderHook(() => usePlacements('mock-home', 0, undefined, ops));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const temp = editorItem({ id: 'new-1', name: '' });
    act(() =>
      result.current.dispatch({ type: 'edit', label: 'Place', items: [temp], selectedId: 'new-1' }),
    );
    await waitFor(() => expect(result.current.editor.items[0]?.id).toBe('souterrain-bed-1'));
    expect(result.current.editor.items[0]?.name).toBe('Bedroom · Bed');
    expect(result.current.editor.selectedId).toBe('souterrain-bed-1');
    expect(api.placements.size).toBe(1);

    act(() => result.current.dispatch({ type: 'undo' }));
    await waitFor(() => expect(api.placements.get('souterrain-bed-1')?.trash).not.toBeNull());
    act(() => result.current.dispatch({ type: 'redo' }));
    await waitFor(() => expect(api.placements.get('souterrain-bed-1')?.trash).toBeNull());
    expect(api.calls('POST', /\/placements$/)).toHaveLength(1);
    await waitFor(() => expect(result.current.syncState.status).toBe('saved'));
  });

  it('does not save during a drag, only when it ends', async () => {
    const api = fakeApi({ placements: [testPlacement()] });
    const { result } = renderHook(() => usePlacements('mock-home', 0, undefined, ops));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const [bed] = result.current.editor.items;
    if (!bed) throw new Error('the bed did not load');
    act(() => result.current.dispatch({ type: 'dragStart', id: bed.id }));
    act(() =>
      result.current.dispatch({
        type: 'dragMove',
        item: { ...bed, position: { x: -3.2, z: 2.5 } },
      }),
    );
    act(() =>
      result.current.dispatch({
        type: 'dragMove',
        item: { ...bed, position: { x: -3.4, z: 2.5 } },
      }),
    );
    await act(() => pass(10));
    expect(api.calls('PATCH', /placements/)).toHaveLength(0);
    act(() => result.current.dispatch({ type: 'dragEnd' }));
    await waitFor(() => expect(api.calls('PATCH', /placements/)).toHaveLength(1));
    expect(api.placements.get(bed.id)?.position).toEqual({ x: -3.4, z: 2.5 });
  });

  it('reloads when the tab is visible again and nothing is pending (an agent moved it)', async () => {
    const api = fakeApi({ placements: [testPlacement()] });
    const { result, rerender } = renderHook(
      ({ visible }) => usePlacements('mock-home', visible, undefined, ops),
      { initialProps: { visible: 0 } },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    api.touch('souterrain-bed-1', { position: { x: -2, z: 2 } });
    rerender({ visible: 1 });
    await waitFor(() => expect(result.current.editor.items[0]?.position).toEqual({ x: -2, z: 2 }));
    expect(api.calls('PATCH', /placements/)).toHaveLength(0);
  });

  it('reports a failed load', async () => {
    const api = fakeApi();
    api.fetch.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')));
    const { result } = renderHook(() => usePlacements('mock-home', 0, undefined, ops));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toEqual({
      sentence: 'The furniture could not be loaded. The server could not be reached.',
      details: 'Failed to fetch',
    });
  });
});

const resumable = (opened: Placement[]) => {
  const waiting: Array<(items: Placement[]) => void> = [];
  let opens = 0;
  const unused = () => Promise.reject(new Error('a staged edit is not saved'));
  const api: PlacementsClient = {
    list: () =>
      opens++ === 0
        ? Promise.resolve({ items: opened })
        : new Promise((resolve) => waiting.push((items) => resolve({ items }))),
    create: unused,
    update: unused,
    remove: unused,
    restore: unused,
  };
  return {
    api,
    get waiting() {
      return waiting.length;
    },
    answer: (items: Placement[]) => act(async () => waiting.shift()?.(items)),
  };
};

const openStaged = async (opened: Placement[]) => {
  const server = resumable(opened);
  const hook = renderHook(
    ({ visible }) => usePlacements('mock-home', visible, server.api, ops, true),
    { initialProps: { visible: 0 } },
  );
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  const [original] = hook.result.current.editor.items;
  if (!original) throw new Error('the bed did not load');
  return { ...hook, server, original };
};

describe('usePlacements, staged, when a tab resumes', () => {
  const bed = testPlacement();
  const moved = { x: -2, z: 2 };
  const elsewhere = testPlacement({ position: { x: -1, z: 1 }, version: 2 });

  it('keeps a move made while the resumed list is on its way, with its proposal and undo', async () => {
    const { result, rerender, server, original } = await openStaged([bed]);
    rerender({ visible: 1 });
    expect(server.waiting).toBe(1);
    const move = { ...original, position: moved };
    act(() => result.current.dispatch({ type: 'edit', label: 'Move', items: [move] }));
    await server.answer([elsewhere]);
    expect(result.current.editor.items).toEqual([move]);
    expect(result.current.before()).toEqual([original]);
    expect(result.current.changes()).toMatchObject([
      { kind: 'update', id: bed.id, body: { version: bed.version, position: moved } },
    ]);
    expect(result.current.syncState.status).toBe('draft');
    act(() => result.current.dispatch({ type: 'undo' }));
    expect(result.current.editor.items).toEqual([original]);
    expect(result.current.changes()).toEqual([]);
    act(() => result.current.dispatch({ type: 'redo' }));
    expect(result.current.editor.items).toEqual([move]);
  });

  it('neither cancels a drag nor moves its start when the resumed list arrives during it', async () => {
    const { result, rerender, server, original } = await openStaged([bed]);
    rerender({ visible: 1 });
    act(() => result.current.dispatch({ type: 'dragStart', id: original.id }));
    act(() =>
      result.current.dispatch({ type: 'dragMove', item: { ...original, position: moved } }),
    );
    await server.answer([elsewhere]);
    expect(result.current.editor.drag).toEqual({ id: original.id, before: original });
    expect(result.current.editor.items[0]?.position).toEqual(moved);
    act(() => result.current.dispatch({ type: 'dragEnd' }));
    expect(result.current.changes()).toHaveLength(1);
    act(() => result.current.dispatch({ type: 'undo' }));
    expect(result.current.editor.items).toEqual([original]);
    act(() => result.current.dispatch({ type: 'redo' }));
    expect(result.current.editor.items[0]?.position).toEqual(moved);
  });

  it.each(['receive', 'rebase'] as const)(
    'lets no older resumed list replace a newer list taken by %s',
    async (take) => {
      const { result, rerender, server } = await openStaged([bed]);
      rerender({ visible: 1 });
      act(() => result.current[take]([elsewhere]));
      await server.answer([bed]);
      expect(result.current.editor.items[0]?.position).toEqual(elsewhere.position);
      expect(result.current.before()[0]?.position).toEqual(elsewhere.position);
      expect(result.current.changes()).toEqual([]);
    },
  );

  it('gives a clean editor the changed list from the server', async () => {
    const { result, rerender, server } = await openStaged([bed]);
    rerender({ visible: 1 });
    act(() => result.current.dispatch({ type: 'select', id: bed.id }));
    await server.answer([elsewhere]);
    expect(result.current.editor.items[0]?.position).toEqual(elsewhere.position);
    expect(result.current.before()[0]?.position).toEqual(elsewhere.position);
    expect(result.current.changes()).toEqual([]);
  });

  it('asks nothing and keeps a draft made before the tab resumed', async () => {
    const { result, rerender, server, original } = await openStaged([bed]);
    const move = { ...original, position: moved };
    act(() => result.current.dispatch({ type: 'edit', label: 'Move', items: [move] }));
    rerender({ visible: 1 });
    expect(server.waiting).toBe(0);
    expect(result.current.editor.items).toEqual([move]);
    expect(result.current.editor.history.past).toHaveLength(1);
    expect(result.current.changes()).toHaveLength(1);
  });
});
