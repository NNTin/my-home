import { useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import type { Visibility } from '../builder/visibility';
import { backdropRequested, type Backdrop } from '../lighting/rig';
import { loadingProgress } from '../loading/loading';
import { inScope } from '../scope/scope';
import type { SaveImage, ViewCamera } from '../views/ImageExport';
import type { NamedView } from '../views/named';

type Views = typeof import('../views/render-views');

export type ShownView = {
  readonly view: NamedView;
  readonly on: boolean;
  readonly before: Visibility;
};

export type NamedViewsState = {
  readonly chunk: Views | undefined;
  readonly asked: boolean;
  readonly view: ShownView | undefined;
  readonly backdrop: Backdrop | undefined;
  readonly saving: boolean;
  readonly rendering: boolean;
};

export type NamedViewsAction =
  | { type: 'loaded'; chunk: Views }
  | { type: 'answered' }
  | { type: 'open'; view: NamedView; before: Visibility }
  | { type: 'replace'; view: NamedView }
  | { type: 'close' }
  | { type: 'leave' }
  | { type: 'backdrop'; backdrop: Backdrop | undefined }
  | { type: 'render'; on: boolean }
  | { type: 'toggleRender' }
  | { type: 'saving'; on: boolean };

export const initialNamedViews = (search: string): NamedViewsState => ({
  chunk: undefined,
  asked: new URLSearchParams(search).get('view') !== null,
  view: undefined,
  backdrop: backdropRequested(search),
  saving: false,
  rendering: false,
});

const withView = (state: NamedViewsState, view: ShownView | undefined): NamedViewsState =>
  state.view === view ? state : { ...state, view };

export function namedViewsReducer(
  state: NamedViewsState,
  action: NamedViewsAction,
): NamedViewsState {
  switch (action.type) {
    case 'loaded':
      return { ...state, chunk: action.chunk };
    case 'answered':
      return state.asked ? { ...state, asked: false } : state;
    case 'open':
      return withView(state, {
        view: action.view,
        on: true,
        before: state.view?.before ?? action.before,
      });
    case 'replace':
      return state.view ? withView(state, { ...state.view, view: action.view }) : state;
    case 'close':
      return withView(state, undefined);
    case 'leave':
      return state.view?.on ? withView(state, { ...state.view, on: false }) : state;
    case 'backdrop':
      return { ...state, backdrop: action.backdrop };
    case 'render':
      return state.rendering === action.on ? state : { ...state, rendering: action.on };
    case 'toggleRender':
      return { ...state, rendering: !state.rendering };
    case 'saving':
      return state.saving === action.on ? state : { ...state, saving: action.on };
  }
}

export const shownName = (state: NamedViewsState) => (state.view?.on ? state.view.view : undefined);

export function useNamedViews() {
  const [state, dispatch] = useReducer(
    namedViewsReducer,
    window.location.search,
    initialNamedViews,
  );
  const saveImage = useRef<SaveImage | undefined>(undefined);
  const viewCamera = useRef<ViewCamera | undefined>(undefined);
  const saveRender = useRef<SaveImage | undefined>(undefined);
  useEffect(
    () =>
      inScope(async (scope) => {
        let chunk;
        try {
          chunk = await import('../views/render-views');
        } catch {
          if (!scope.ended) dispatch({ type: 'answered' });
        }
        if (chunk && !scope.ended) dispatch({ type: 'loaded', chunk });
        loadingProgress('views');
      }),
    [],
  );
  const { chunk, asked } = state;
  const named = shownName(state);
  useEffect(() => {
    if (!asked) chunk?.writeViewUrl(named);
  }, [chunk, named, asked]);
  const viewOn = useRef(false);
  useLayoutEffect(() => {
    viewOn.current = named !== undefined;
  }, [named]);
  const actions = useMemo(
    () => ({
      answer: () => dispatch({ type: 'answered' }),
      open: (view: NamedView, before: Visibility) => dispatch({ type: 'open', view, before }),
      replace: (view: NamedView) => dispatch({ type: 'replace', view }),
      close: () => dispatch({ type: 'close' }),
      leave: () => {
        if (viewOn.current) dispatch({ type: 'leave' });
      },
      chooseBackdrop: (backdrop: Backdrop | undefined) => dispatch({ type: 'backdrop', backdrop }),
      render: (on: boolean) => dispatch({ type: 'render', on }),
      toggleRender: () => dispatch({ type: 'toggleRender' }),
    }),
    [],
  );
  const save = (kind: string, onFailure: () => void) => {
    const run = saveRender.current ?? saveImage.current;
    if (!run || state.saving) return;
    dispatch({ type: 'saving', on: true });
    const made = run(kind);
    const saved = async () => {
      try {
        await made;
      } catch {
        onFailure();
      } finally {
        dispatch({ type: 'saving', on: false });
      }
    };
    void saved();
  };
  return { ...state, saveImage, viewCamera, saveRender, save, ...actions };
}
