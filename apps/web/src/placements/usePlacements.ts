import { useRuns } from '../scope/useRuns';
import type { Placement } from '@my-home/shared';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { placementsApi, usesApi } from '../api';
import { session } from '../api/session';
import { editorReducer, initialEditorState, type EditorAction } from '../editor/editorState';
import type { EditorItem } from '../editor/item';
import {
  PlacementSync,
  type OpStore,
  type PlacementsClient,
  type SyncState,
  type SyncView,
} from './sync';
import { failed, type Problem } from '../problem/problem';
import { firstPlacements } from './firstLoad';
import type { HistoryClient } from './sessionUndo';
import { useSessionUndo } from './useSessionUndo';

const BUSY = 'Wait for the previous furniture sync, then retry.';

export function useVisibleAgain(): number {
  const [count, setCount] = useState(0);
  useEffect(() => session.onResume(() => setCount((n) => n + 1)), []);
  return count;
}

const sameItems = (a: readonly EditorItem[], b: readonly EditorItem[]) =>
  JSON.stringify(a) === JSON.stringify(b);

export function usePlacements(
  homeId: string,
  visibleAgain: number,
  api: PlacementsClient = placementsApi,
  ops?: OpStore,
  historyApi: HistoryClient = usesApi,
) {
  const [editor, dispatch] = useReducer(editorReducer, undefined, () => initialEditorState());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Problem>();
  const [syncState, setSyncState] = useState<SyncState>({ status: 'saved', restored: false });
  const history = useSessionUndo(homeId, historyApi);
  const { written } = history;
  const sync = useMemo(
    () =>
      new PlacementSync({
        homeId,
        api,
        ...(ops && { ops }),
        onChange: setSyncState,
        onSynced: (from, item) => dispatch({ type: 'synced', from, item }),
        onWritten: written,
      }),
    [homeId, api, ops, written],
  );

  const started = useRef<PlacementSync>(undefined);
  useEffect(() => {
    if (started.current === sync) return;
    started.current = sync;
    const load = async () => {
      try {
        const { items } = await (firstPlacements(homeId) ?? api.list(homeId));
        setError(undefined);
        dispatch({ type: 'load', items: sync.open(items) });
      } catch (err) {
        setError(failed('The furniture could not be loaded.', err));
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

  const latest = useRef(editor);
  useEffect(() => {
    latest.current = editor;
  });
  const resumes = useRuns();
  const change = useCallback(
    (action: EditorAction) => {
      if (action.type !== 'select') resumes.end();
      dispatch(action);
    },
    [resumes],
  );
  useEffect(() => {
    const items = () => latest.current.items;
    if (visibleAgain === 0 || !sync.idle) return;
    const run = resumes.start();
    const resume = async () => {
      try {
        const { items: placements } = await api.list(homeId);
        if (run.ended || latest.current.drag) return;
        const next = sync.refresh(placements);
        if (next && !sameItems(next, items())) dispatch({ type: 'refresh', items: next });
      } catch {
        return;
      }
    };
    void resume();
    return () => run.end();
  }, [api, homeId, resumes, sync, visibleAgain]);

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

  const view = useMemo<SyncView>(
    () => ({ ...syncState, dismissKept: () => sync.dismissKept() }),
    [sync, syncState],
  );

  const receive = (list: Placement[]) => {
    const received = sync.settle(list);
    if (!received) throw new Error(BUSY);
    change({ type: 'refresh', items: received });
  };

  const steps = {
    settle: () => sync.flush(),
    saved: () => sync.idle,
    reload: async () => {
      const { items } = await api.list(homeId);
      const received = sync.refresh(items);
      if (received) change({ type: 'refresh', items: received });
    },
  };
  const { session, undoing, undoError } = history;

  return {
    loading,
    error,
    editor,
    syncState: view,
    canUndo: session.canUndo && !undoing && !editor.drag,
    canRedo: session.canRedo && !undoing && !editor.drag,
    undoing,
    undoError,
    panelError: error ?? undoError,
    undo: () => history.step('undo', steps),
    redo: () => history.step('redo', steps),
    receive,
    dispatch: change,
  };
}
export type PlacementsController = ReturnType<typeof usePlacements>;
