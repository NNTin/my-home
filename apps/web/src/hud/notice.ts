import { useMemo, useReducer } from 'react';

export type Notice = { readonly message: string };

export type NoticeState = { readonly shown?: Notice; readonly held?: string };

export type NoticeAction =
  | { type: 'show'; message: string }
  | { type: 'hold'; reason: string | undefined }
  | { type: 'release' };

export function noticeReducer(state: NoticeState, action: NoticeAction): NoticeState {
  switch (action.type) {
    case 'show':
      return { ...state, shown: { message: action.message } };
    case 'hold':
      if (state.held === action.reason) return state;
      return action.reason === undefined
        ? state.shown
          ? { shown: state.shown }
          : {}
        : { ...state, held: action.reason };
    case 'release':
      return state.held === undefined ? state : { shown: { message: state.held } };
  }
}

export function useNotice() {
  const [state, dispatch] = useReducer(noticeReducer, {});
  const actions = useMemo(
    () => ({
      show: (message: string) => dispatch({ type: 'show', message }),
      hold: (reason: string | undefined) => dispatch({ type: 'hold', reason }),
      release: () => dispatch({ type: 'release' }),
    }),
    [],
  );
  return { notice: state.shown, ...actions };
}
