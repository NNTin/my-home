import { useCallback, useEffect, type RefObject } from 'react';
import type { Figure } from './figure';

export const walkStart: { back: (() => void) | undefined } = { back: undefined };

export function useWalkPlace(figureRef: RefObject<Figure>, start: Figure) {
  const place = useCallback(
    (figure: Figure) => {
      figureRef.current = figure;
    },
    [figureRef],
  );
  useEffect(() => {
    walkStart.back = () => place(start);
    return () => {
      walkStart.back = undefined;
    };
  }, [place, start]);
  return place;
}
