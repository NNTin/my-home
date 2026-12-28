import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROBE_PATH, session, watchSession } from '../api/session';
import { fakeApi } from '../test/fakeApi';
import { pass, fakeTime } from '../test/time';
import { editorItem, testPlacement } from '../test/fixtures';
import type { EditorItem } from '../editor/item';
import type { OpStore, Outbox, PendingOp } from './sync';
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

describe('usePlacements, the viewer’s undo through the server’s history', () => {
  const moved = { x: -2, z: 2 };

  const opened = async () => {
    const api = fakeApi({ placements: [testPlacement()] });
    const hook = renderHook(() => usePlacements('mock-home', 0, undefined, ops));
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    const [bed] = hook.result.current.editor.items;
    if (!bed) throw new Error('the bed did not load');
    return { api, ...hook, bed };
  };
  const move = async (
    result: { current: ReturnType<typeof usePlacements> },
    bed: EditorItem,
    api: ReturnType<typeof fakeApi>,
  ) => {
    act(() =>
      result.current.dispatch({
        type: 'edit',
        label: 'Move',
        items: [{ ...bed, position: moved }],
      }),
    );
    await waitFor(() => expect(api.placements.get(bed.id)?.position).toEqual(moved));
    await waitFor(() => expect(result.current.canUndo).toBe(true));
  };

  it('saves a move at once, so a reload of the tab keeps it', async () => {
    const { api, result, unmount, bed } = await opened();
    await move(result, bed, api);
    expect(result.current.syncState.status).toBe('saved');
    unmount();
    const again = renderHook(() => usePlacements('mock-home', 0, undefined, memoryOps()));
    await waitFor(() => expect(again.result.current.loading).toBe(false));
    expect(again.result.current.editor.items[0]?.position).toEqual(moved);
  });

  it('puts a moved piece back on undo, with an undo entry in its history, and redoes it', async () => {
    const { api, result, bed } = await opened();
    await move(result, bed, api);
    const update = api.history.find((e) => e.action === 'update' && e.useId === bed.id);
    await act(() => result.current.undo());
    expect(api.placements.get(bed.id)?.position).toEqual(bed.position);
    expect(result.current.editor.items[0]?.position).toEqual(bed.position);
    const undone = api.history.filter((e) => e.action === 'undo');
    expect(undone).toHaveLength(1);
    expect(undone[0]?.undoesId).toBe(update?.id);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(true);
    expect(api.calls('PATCH', /placements/)).toHaveLength(1);

    await act(() => result.current.redo());
    expect(api.placements.get(bed.id)?.position).toEqual(moved);
    expect(result.current.editor.items[0]?.position).toEqual(moved);
    expect(api.history.filter((e) => e.action === 'undo').at(-1)?.undoesId).toBe(undone[0]?.id);
    expect(result.current.canUndo).toBe(true);
  });

  it('undoes a placed piece into the trash, and redo brings it back', async () => {
    const api = fakeApi();
    const { result } = renderHook(() => usePlacements('mock-home', 0, undefined, ops));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const temp = editorItem({ id: 'new-1', name: '' });
    act(() =>
      result.current.dispatch({ type: 'edit', label: 'Place', items: [temp], selectedId: 'new-1' }),
    );
    await waitFor(() => expect(result.current.canUndo).toBe(true));
    await act(() => result.current.undo());
    expect(api.placements.get('souterrain-bed-1')?.trash).not.toBeNull();
    expect(result.current.editor.items).toEqual([]);
    await act(() => result.current.redo());
    expect(api.placements.get('souterrain-bed-1')?.trash).toBeNull();
    expect(result.current.editor.items.map((i) => i.id)).toEqual(['souterrain-bed-1']);
    expect(api.calls('POST', /\/placements$/)).toHaveLength(1);
  });

  it('says so, and changes nothing, when the piece was moved elsewhere since', async () => {
    const { api, result, bed } = await opened();
    await move(result, bed, api);
    const elsewhere = { x: 1, z: 1 };
    api.touch(bed.id, { position: elsewhere });
    await act(() => result.current.undo());
    expect(api.placements.get(bed.id)?.position).toEqual(elsewhere);
    expect(result.current.editor.items[0]?.position).toEqual(elsewhere);
    expect(result.current.undoError?.sentence).toMatch(/^Changed again later/);
  });

  it('keeps the step when the undo itself fails, so the next undo retries the same change', async () => {
    const { api, result, bed } = await opened();
    await move(result, bed, api);
    act(() =>
      result.current.dispatch({
        type: 'edit',
        label: 'Move',
        items: [{ ...bed, position: { x: 3, z: -1 } }],
      }),
    );
    await waitFor(() => expect(api.placements.get(bed.id)?.position).toEqual({ x: 3, z: -1 }));
    await waitFor(() => expect(result.current.syncState.status).toBe('saved'));
    const newest = api.history.filter((e) => e.action === 'update' && e.useId === bed.id).at(-1);
    const served = globalThis.fetch;
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === 'POST' && String(input).endsWith('/undo')
        ? Promise.resolve(new Response('{"message":"down"}', { status: 503 }))
        : served(input, init),
    );
    await act(() => result.current.undo());
    expect(result.current.undoError?.sentence).toMatch(/^The change could not be undone\./);
    expect(api.history.filter((e) => e.action === 'undo')).toEqual([]);
    expect(result.current.canUndo).toBe(true);
    vi.stubGlobal('fetch', served);
    await act(() => result.current.undo());
    const undone = api.history.filter((e) => e.action === 'undo');
    expect(undone.map((e) => e.undoesId)).toEqual([newest?.id]);
    expect(api.placements.get(bed.id)?.position).toEqual(moved);
  });

  it('keeps an unsaved move when undo is pressed before its retry, and undoes nothing', async () => {
    const { api, result, bed } = await opened();
    await move(result, bed, api);
    const served = globalThis.fetch;
    let down = true;
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
      down && init?.method === 'PATCH'
        ? Promise.resolve(new Response('{"message":"down"}', { status: 503 }))
        : served(input, init),
    );
    const later = { x: 3, z: -1 };
    act(() =>
      result.current.dispatch({
        type: 'edit',
        label: 'Move',
        items: [{ ...bed, position: later }],
      }),
    );
    await waitFor(() => expect(result.current.syncState.status).toBe('offline'));
    await act(() => result.current.undo());
    expect(result.current.undoError?.sentence).toBe('Wait for the furniture to save, then undo.');
    expect(api.history.filter((e) => e.action === 'undo')).toEqual([]);
    expect(result.current.editor.items[0]?.position).toEqual(later);
    expect(ops.read('mock-home').ops).toHaveLength(1);
    expect(api.placements.get(bed.id)?.position).toEqual(moved);
    expect(result.current.canUndo).toBe(true);
    down = false;
  });

  it('does not overwrite a piece another tab changed since: the outdated version is refused', async () => {
    const { api, result, bed } = await opened();
    const elsewhere = { x: 1, z: 1 };
    api.touch(bed.id, { position: elsewhere });
    act(() =>
      result.current.dispatch({
        type: 'edit',
        label: 'Move',
        items: [{ ...bed, position: moved }],
      }),
    );
    await waitFor(() => expect(result.current.syncState.status).toBe('conflict'));
    expect(api.calls('PATCH', /placements/)).toHaveLength(1);
    expect(api.placements.get(bed.id)?.position).toEqual(elsewhere);
    expect(result.current.editor.items[0]?.position).toEqual(elsewhere);
    expect(result.current.syncState.changedElsewhere).toEqual([bed.name]);
    expect(result.current.canUndo).toBe(false);
  });
});
