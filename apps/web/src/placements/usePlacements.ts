import { inScope } from '../scope/scope';
import type { Placement } from '@my-home/shared';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { placementsApi } from '../api';
import { editorReducer, initialEditorState, type EditorAction } from '../editor/editorState';
import type { EditorItem } from '../editor/item';
import { rebasePlacements } from './placementEdits';
import {
  PlacementSync,
  type OpStore,
  type PlacementsClient,
  type SyncState,
  type SyncView,
} from './sync';

const BUSY = 'Wait for the previous furniture sync, then retry.';
const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function useVisibleAgain(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const onChange = () => {
      if (document.visibilityState === 'visible') setCount((n) => n + 1);
    };
    return inScope((scope) => void scope.listen(document, 'visibilitychange', onChange));
  }, []);
  return count;
}

const sameItems = (a: readonly EditorItem[], b: readonly EditorItem[]) =>
  JSON.stringify(a) === JSON.stringify(b);

export function usePlacements(
  homeId: string,
  visibleAgain: number,
  api: PlacementsClient = placementsApi,
  ops?: OpStore,
  staged = false,
) {
  const [editor, dispatch] = useReducer(editorReducer, undefined, () => initialEditorState());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [syncState, setSyncState] = useState<SyncState>({ status: 'saved', restored: false });

  const sync = useMemo(
    () =>
      new PlacementSync({
        homeId,
        api,
        ...(ops && { ops }),
        onChange: setSyncState,
        onSynced: (from, item) => dispatch({ type: 'synced', from, item }),
      }),
    [homeId, api, ops],
  );

  const started = useRef<PlacementSync>(undefined);
  useEffect(() => {
    if (started.current === sync) return;
    started.current = sync;
    const load = async () => {
      try {
        const { items } = await api.list(homeId);
        setError(undefined);
        dispatch({ type: 'load', items: sync.open(items) });
      } catch (err) {
        setError(`Loading the furniture failed: ${errorMessage(err)}`);
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [api, homeId, sync]);

  useEffect(() => {
    if (staged || loading || editor.drag) return;
    sync.edit(editor.items);
  }, [editor.items, editor.drag, loading, staged, sync]);

  const items = useRef(editor.items);
  useEffect(() => {
    items.current = editor.items;
  });
  useEffect(() => {
    if (visibleAgain === 0 || !sync.idle || (staged && sync.proposal(items.current).length)) return;
    return inScope(async (scope) => {
      try {
        const { items: placements } = await api.list(homeId);
        if (scope.ended) return;
        const next = sync.refresh(placements);
        if (next && !sameItems(next, items.current)) dispatch({ type: 'refresh', items: next });
      } catch {
        return;
      }
    });
  }, [api, homeId, staged, sync, visibleAgain]);

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => {
        if (!mounted.current) sync.close();
      });
    };
  }, [sync]);

  const proposal = useMemo(
    () => (staged && !loading && !editor.drag ? sync.proposal(editor.items) : []),
    [editor.drag, editor.items, loading, staged, sync],
  );
  const view = useMemo<SyncView>(
    () => ({
      ...syncState,
      ...(proposal.length > 0 && { status: 'draft' as const }),
      dismissKept: () => sync.dismissKept(),
    }),
    [proposal.length, sync, syncState],
  );
  return {
    loading,
    error,
    editor,
    syncState: view,
    before: () => sync.savedItems(),
    changes: () => proposal,
    discard: () => dispatch({ type: 'refresh', items: sync.savedItems() }),
    receive: (list: Placement[], created?: Record<string, string>) => {
      const received = sync.settle(list);
      if (!received) throw new Error(BUSY);
      const selected = editor.selectedId && created?.[editor.selectedId];
      dispatch({ type: 'refresh', items: received });
      if (selected) dispatch({ type: 'select', id: selected });
    },
    rebase: (list: Placement[]) => {
      const items = rebasePlacements(list, editor.items, proposal);
      if (!sync.settle(list)) throw new Error(BUSY);
      dispatch({ type: 'refresh', items });
    },
    dispatch: dispatch as (action: EditorAction) => void,
  };
}
export type PlacementsController = ReturnType<typeof usePlacements>;

export const useStagedPlacements = (homeId: string, visibleAgain: number) =>
  usePlacements(homeId, visibleAgain, placementsApi, undefined, true);
