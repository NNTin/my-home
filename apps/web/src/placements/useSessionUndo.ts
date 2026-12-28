import { useCallback, useMemo, useState } from 'react';
import type { Placement } from '@my-home/shared';
import { failed, problem, type Problem } from '../problem/problem';
import { SessionUndo, type HistoryClient } from './sessionUndo';

export interface UndoSteps {
  settle(): Promise<void>;
  saved(): boolean;
  reload(): Promise<void>;
}

const UNSAVED = problem('Wait for the furniture to save, then undo.');

export function useSessionUndo(homeId: string, historyApi: HistoryClient) {
  const [, setTurn] = useState(0);
  const [undoing, setUndoing] = useState(false);
  const [undoError, setUndoError] = useState<Problem>();
  const session = useMemo(
    () => new SessionUndo(homeId, historyApi, () => setTurn((n) => n + 1)),
    [homeId, historyApi],
  );

  const written = useCallback(
    (placement: Placement) => {
      setUndoError(undefined);
      session.written(placement);
    },
    [session],
  );

  const step = async (way: 'undo' | 'redo', steps: UndoSteps) => {
    if (undoing) return;
    setUndoing(true);
    setUndoError(undefined);
    try {
      await steps.settle();
      if (!steps.saved()) {
        setUndoError(UNSAVED);
        return;
      }
      const said = await session[way]();
      if (said) setUndoError(said);
      await steps.reload();
    } catch (err) {
      setUndoError(failed('The furniture could not be reloaded.', err));
    } finally {
      setUndoing(false);
    }
  };

  return {
    session,
    undoing,
    undoError,
    written,
    step,
  };
}
