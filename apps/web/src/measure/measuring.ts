import { useCallback, useMemo, useReducer, useRef } from 'react';
import { NO_MEASUREMENT, withPoint, type Measurement, type Point } from './measure';

export type Cross = [x: number, y: number];

export type Measuring =
  | { readonly on: false }
  | {
      readonly on: true;
      readonly points: Measurement;
      readonly missed: boolean;
      readonly cross: Cross;
    };

export type MeasuringAction =
  | { type: 'start' }
  | { type: 'stop' }
  | { type: 'pick'; point: Point | undefined }
  | { type: 'clear' }
  | { type: 'cross'; cross: Cross };

export const NOT_MEASURING: Measuring = { on: false };

export function measuringReducer(state: Measuring, action: MeasuringAction): Measuring {
  if (action.type === 'start')
    return { on: true, points: NO_MEASUREMENT, missed: false, cross: [0.5, 0.5] };
  if (!state.on) return state;
  switch (action.type) {
    case 'stop':
      return NOT_MEASURING;
    case 'pick':
      return action.point
        ? { ...state, points: withPoint(state.points, action.point), missed: false }
        : { ...state, missed: true };
    case 'clear':
      return { ...state, points: NO_MEASUREMENT, missed: false };
    case 'cross':
      return { ...state, cross: action.cross };
  }
}

export function useMeasuring() {
  const [measuring, dispatch] = useReducer(measuringReducer, NOT_MEASURING);
  const pickRef = useRef<((x: number, y: number) => void) | undefined>(undefined);
  const actions = useMemo(
    () => ({
      start: () => dispatch({ type: 'start' }),
      stop: () => dispatch({ type: 'stop' }),
      pick: (point: Point | undefined) => dispatch({ type: 'pick', point }),
      clear: () => dispatch({ type: 'clear' }),
      moveCross: (cross: Cross) => dispatch({ type: 'cross', cross }),
    }),
    [],
  );
  const cross = measuring.on ? measuring.cross : undefined;
  const pickCross = useCallback(() => {
    if (cross) pickRef.current?.(...cross);
  }, [cross]);
  return { measuring, pickRef, pickCross, ...actions };
}
