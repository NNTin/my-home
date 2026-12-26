import { useRuns } from '../scope/useRuns';
import type { Placement } from '@my-home/shared';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { placementsApi } from '../api';
import { session } from '../api/session';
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
import { failed, type Problem } from '../problem/problem';
import { firstPlacements } from './firstLoad';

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
  staged = false,
) {
  const [editor, dispatch] = useReducer(editorReducer, undefined, () => initialEditorState());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Problem>();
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
    if (staged || loading || editor.drag) return;
    sync.edit(editor.items);
  }, [editor.items, editor.drag, loading, staged, sync]);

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
    if (visibleAgain === 0 || !sync.idle || (staged && sync.proposal(items()).length)) return;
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
  }, [api, homeId, resumes, staged, sync, visibleAgain]);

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
    versions: () => sync.savedVersions(),
    changes: () => proposal,
    discard: () => change({ type: 'refresh', items: sync.savedItems() }),
    receive: (list: Placement[], created?: Record<string, string>) => {
      const received = sync.settle(list);
      if (!received) throw new Error(BUSY);
      const selected = editor.selectedId && created?.[editor.selectedId];
      change({ type: 'refresh', items: received });
      if (selected) change({ type: 'select', id: selected });
    },
    rebase: (list: Placement[]) => {
      const items = rebasePlacements(list, editor.items, proposal);
      if (!sync.settle(list)) throw new Error(BUSY);
      change({ type: 'refresh', items });
    },
    dispatch: change,
  };
}
export type PlacementsController = ReturnType<typeof usePlacements>;

export const useStagedPlacements = (homeId: string, visibleAgain: number) =>
  usePlacements(homeId, visibleAgain, placementsApi, undefined, true);
