import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { inScope } from '../scope/scope';
import type { Figure } from './figure';
import type { CameraMode } from './useCompass';
import { saveLocateStart, saveWalkSession, type WalkSession } from './walkSession';

interface KeptWalk {
  homeId: string;
  view: WalkSession['view'];
  mode: CameraMode;
  figure: Figure;
  figureRef: RefObject<Figure>;
  place: string;
  draft: WalkSession['draft'];
}

export function useKeptWalk({ homeId, view, mode, figure, figureRef, place, draft }: KeptWalk) {
  const kept = useRef<Pick<WalkSession, 'pending' | 'draft'>>({ ...(draft && { draft }) });
  const keep = useRef(() => {});
  useEffect(() => saveLocateStart(homeId, figure, place), [homeId, figure, place]);
  useEffect(() => {
    keep.current = () =>
      saveWalkSession({ homeId, view, figure: figureRef.current, mode, ...kept.current });
    keep.current();
  }, [homeId, view, mode, figureRef]);
  useEffect(
    () =>
      inScope((scope) => {
        scope.listen(document, 'visibilitychange', () => {
          if (document.visibilityState === 'hidden') keep.current();
        });
        scope.listen(window, 'pagehide', () => keep.current());
        scope.onEnd(() => saveWalkSession(undefined));
      }),
    [],
  );
  const keepPending = useCallback((pending: WalkSession['pending']) => {
    if (pending) kept.current.pending = pending;
    else delete kept.current.pending;
    keep.current();
  }, []);
  const keepDraft = useCallback((next: WalkSession['draft']) => {
    if (next) kept.current.draft = next;
    else delete kept.current.draft;
    keep.current();
  }, []);
  return { keepPending, keepDraft };
}
