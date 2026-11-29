import { inScope } from '../scope/scope';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { placementsApi } from '../api';
import { editorReducer, initialEditorState, type EditorAction } from '../editor/editorState';
import type { EditorItem } from '../editor/item';
import { PlacementSync, type OpStore, type PlacementsClient, type SyncState } from './sync';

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
    if (loading || editor.drag) return;
    sync.edit(editor.items);
  }, [editor.items, editor.drag, loading, sync]);

  const items = useRef(editor.items);
  useEffect(() => {
    items.current = editor.items;
  });
  useEffect(() => {
    if (visibleAgain === 0 || !sync.idle) return;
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
  }, [api, homeId, sync, visibleAgain]);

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

  return {
    loading,
    error,
    editor,
    syncState,
    dispatch: dispatch as (action: EditorAction) => void,
  };
}
export type PlacementsController = ReturnType<typeof usePlacements>;
