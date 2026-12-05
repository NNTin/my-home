import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  NOT_MEASURING,
  measuringReducer,
  useMeasuring,
  type Measuring,
  type MeasuringAction,
} from './measuring';

const A = [0, 0, 0] as const;
const B = [3, 0, 4] as const;
const C = [1, 1, 1] as const;

const started = () => measuringReducer(NOT_MEASURING, { type: 'start' });

describe('the measuring owner', () => {
  it('starts with no points, nothing missed and the cross in the middle', () => {
    expect(started()).toEqual({ on: true, points: [], missed: false, cross: [0.5, 0.5] });
  });

  it('picks two points, then starts a new pair with the third', () => {
    let state = started();
    state = measuringReducer(state, { type: 'pick', point: A });
    state = measuringReducer(state, { type: 'pick', point: B });
    expect(state.on && state.points).toEqual([A, B]);
    state = measuringReducer(state, { type: 'pick', point: C });
    expect(state.on && state.points).toEqual([C]);
  });

  it('marks a miss and keeps the points, and the next pick clears the miss', () => {
    let state = measuringReducer(started(), { type: 'pick', point: A });
    state = measuringReducer(state, { type: 'pick', point: undefined });
    expect(state).toMatchObject({ points: [A], missed: true });
    state = measuringReducer(state, { type: 'pick', point: B });
    expect(state).toMatchObject({ points: [A, B], missed: false });
  });

  it('clears the points but stays on, and moves the cross', () => {
    let state = measuringReducer(started(), { type: 'pick', point: A });
    state = measuringReducer(state, { type: 'cross', cross: [0.2, 0.7] });
    state = measuringReducer(state, { type: 'clear' });
    expect(state).toEqual({ on: true, points: [], missed: false, cross: [0.2, 0.7] });
  });

  it('holds no points, miss or cross when off: stopping forgets them, a new start begins afresh', () => {
    let state: Measuring = measuringReducer(started(), { type: 'pick', point: A });
    state = measuringReducer(state, { type: 'cross', cross: [0.1, 0.1] });
    state = measuringReducer(state, { type: 'stop' });
    expect(state).toEqual({ on: false });
    expect(measuringReducer(state, { type: 'start' })).toEqual(started());
  });

  it('ignores a pick, a clear, a cross and a stop when off', () => {
    const actions: MeasuringAction[] = [
      { type: 'pick', point: A },
      { type: 'clear' },
      { type: 'cross', cross: [0, 0] },
      { type: 'stop' },
    ];
    for (const action of actions)
      expect(measuringReducer(NOT_MEASURING, action)).toBe(NOT_MEASURING);
  });

  it('picks at the cross through the scene callback it holds', () => {
    const { result } = renderHook(() => useMeasuring());
    const pick = vi.fn();
    result.current.pickRef.current = pick;
    result.current.pickCross();
    expect(pick).not.toHaveBeenCalled();
    act(() => result.current.start());
    act(() => result.current.moveCross([0.25, 0.75]));
    result.current.pickCross();
    expect(pick).toHaveBeenCalledWith(0.25, 0.75);
  });
});
