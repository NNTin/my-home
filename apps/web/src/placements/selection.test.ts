import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HIGHLIGHT_MS,
  NOTHING_SELECTED,
  pieceMarks,
  selectedId,
  selectionReducer,
  useSelection,
  type SelectionState,
} from './selection';

const run = (state: SelectionState, ...actions: Parameters<typeof selectionReducer>[1][]) =>
  actions.reduce(selectionReducer, state);

describe('the selection owner', () => {
  it('selects a piece and highlights it', () => {
    const state = run(NOTHING_SELECTED, { type: 'piece', id: 'door-1' });
    expect(state).toEqual({ selected: { kind: 'piece', id: 'door-1' }, highlight: 'door-1' });
  });

  it('never holds a piece and a room at once: each selection replaces the other', () => {
    const room = run(NOTHING_SELECTED, { type: 'piece', id: 'door-1' }, { type: 'room', id: 'r1' });
    expect([selectedId(room, 'piece'), selectedId(room, 'room')]).toEqual([undefined, 'r1']);
    const piece = run(room, { type: 'piece', id: 'door-2' });
    expect([selectedId(piece, 'piece'), selectedId(piece, 'room')]).toEqual(['door-2', undefined]);
  });

  it('clears a piece only when a piece is selected, and a room only when a room is', () => {
    const room = run(NOTHING_SELECTED, { type: 'room', id: 'r1' });
    expect(run(room, { type: 'clearPiece' })).toBe(room);
    expect(run(room, { type: 'clearRoom' }).selected).toEqual({ kind: 'none' });
    const piece = run(NOTHING_SELECTED, { type: 'piece', id: 'door-1' });
    expect(run(piece, { type: 'clearRoom' })).toBe(piece);
    expect(run(piece, { type: 'clearPiece' }).selected).toEqual({ kind: 'none' });
  });

  it('selects no room where there is none, which clears a piece too', () => {
    const state = run(
      NOTHING_SELECTED,
      { type: 'piece', id: 'door-1' },
      { type: 'room', id: undefined },
    );
    expect(state.selected).toEqual({ kind: 'none' });
  });

  it('keeps the highlight past a clear until it ends', () => {
    const state = run(NOTHING_SELECTED, { type: 'piece', id: 'door-1' }, { type: 'clear' });
    expect(state).toEqual({ selected: { kind: 'none' }, highlight: 'door-1' });
    expect(run(state, { type: 'unhighlight' })).toEqual({ selected: { kind: 'none' } });
  });
});

describe('the selection hook', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('ends the highlight after its time and keeps the selection', () => {
    const { result } = renderHook(() => useSelection());
    act(() => result.current.selectPiece('door-1'));
    expect(result.current.highlight).toBe('door-1');
    act(() => {
      vi.advanceTimersByTime(HIGHLIGHT_MS - 1);
    });
    expect(result.current.highlight).toBe('door-1');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.highlight).toBeUndefined();
    expect(result.current.pieceId).toBe('door-1');
  });
});

describe('the marks on the scene’s pieces', () => {
  it('show the selected piece, and none while looking through a camera', () => {
    const selection = { pieceId: 'window-a', highlight: 'window-b' };
    expect(pieceMarks(selection, false)).toEqual({
      selectedId: 'window-a',
      highlightId: 'window-b',
    });
    expect(pieceMarks(selection, true)).toEqual({ selectedId: undefined, highlightId: 'window-b' });
  });
});
