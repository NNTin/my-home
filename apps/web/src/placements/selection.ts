import { useEffect, useMemo, useReducer } from 'react';
import { inScope } from '../scope/scope';
import { useSelectProbe } from './selectProbe';

export const HIGHLIGHT_MS = 2000;

export type Selected =
  | { readonly kind: 'none' }
  | { readonly kind: 'piece'; readonly id: string }
  | { readonly kind: 'room'; readonly id: string };

export type SelectionState = { readonly selected: Selected; readonly highlight?: string };

export type SelectionAction =
  | { type: 'piece'; id: string }
  | { type: 'room'; id: string | undefined }
  | { type: 'clearPiece' }
  | { type: 'clearRoom' }
  | { type: 'clear' }
  | { type: 'unhighlight' };

const NONE: Selected = { kind: 'none' };

export const NOTHING_SELECTED: SelectionState = { selected: NONE };

const select = (state: SelectionState, selected: Selected): SelectionState =>
  state.selected === selected ? state : { ...state, selected };

const unless = (state: SelectionState, kind: Selected['kind']): SelectionState =>
  state.selected.kind === kind ? select(state, NONE) : state;

export function selectionReducer(state: SelectionState, action: SelectionAction): SelectionState {
  switch (action.type) {
    case 'piece':
      return { selected: { kind: 'piece', id: action.id }, highlight: action.id };
    case 'room':
      return select(state, action.id === undefined ? NONE : { kind: 'room', id: action.id });
    case 'clearPiece':
      return unless(state, 'piece');
    case 'clearRoom':
      return unless(state, 'room');
    case 'clear':
      return select(state, NONE);
    case 'unhighlight':
      return state.highlight === undefined ? state : { selected: state.selected };
  }
}

export const selectedId = (state: SelectionState, kind: 'piece' | 'room') =>
  state.selected.kind === kind ? state.selected.id : undefined;

export function useSelection() {
  const [state, dispatch] = useReducer(selectionReducer, NOTHING_SELECTED);
  const { highlight } = state;
  useEffect(() => {
    if (highlight === undefined) return;
    return inScope(
      (scope) => void scope.after(HIGHLIGHT_MS, () => dispatch({ type: 'unhighlight' })),
    );
  }, [highlight]);
  const actions = useMemo(
    () => ({
      selectPiece: (id: string) => dispatch({ type: 'piece', id }),
      selectRoom: (id: string | undefined) => dispatch({ type: 'room', id }),
      clearPiece: () => dispatch({ type: 'clearPiece' }),
      clearRoom: () => dispatch({ type: 'clearRoom' }),
      clear: () => dispatch({ type: 'clear' }),
    }),
    [],
  );
  useSelectProbe(actions.selectPiece);
  return {
    pieceId: selectedId(state, 'piece'),
    roomId: selectedId(state, 'room'),
    highlight,
    ...actions,
  };
}

export const pieceMarks = (
  selection: { pieceId?: string | undefined; highlight?: string | undefined },
  looking: boolean,
) => ({
  highlightId: selection.highlight,
  selectedId: looking ? undefined : selection.pieceId,
});
