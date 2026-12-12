import type { PhotoPose } from '@my-home/shared';
import { useMemo, useReducer } from 'react';

export type PhotoFocus =
  | { readonly kind: 'none' }
  | { readonly kind: 'selected'; readonly photoId: string }
  | { readonly kind: 'viewing'; readonly photoId: string; readonly draft?: PhotoPose }
  | { readonly kind: 'capturing'; readonly requestId?: string; readonly camera: boolean };

export type PhotoFocusAction =
  | { type: 'select'; photoId: string | undefined }
  | { type: 'view'; on: boolean }
  | { type: 'draft'; pose: PhotoPose | undefined }
  | { type: 'choose'; requestId: string | undefined }
  | { type: 'camera'; open: boolean }
  | { type: 'leave' };

export const NO_FOCUS: PhotoFocus = { kind: 'none' };

const capturing = (requestId: string | undefined, camera: boolean): PhotoFocus =>
  requestId === undefined && !camera
    ? NO_FOCUS
    : { kind: 'capturing', camera, ...(requestId !== undefined && { requestId }) };

const select = (state: PhotoFocus, photoId: string | undefined): PhotoFocus => {
  if (photoId === undefined) return NO_FOCUS;
  if (state.kind === 'viewing')
    return state.photoId === photoId ? state : { kind: 'viewing', photoId };
  if (state.kind === 'selected' && state.photoId === photoId) return state;
  return { kind: 'selected', photoId };
};

const view = (state: PhotoFocus, on: boolean): PhotoFocus => {
  if (state.kind === 'selected' && on) return { kind: 'viewing', photoId: state.photoId };
  if (state.kind === 'viewing' && !on) return { kind: 'selected', photoId: state.photoId };
  return state;
};

const draft = (state: PhotoFocus, pose: PhotoPose | undefined): PhotoFocus => {
  if (state.kind !== 'viewing' || state.draft === pose) return state;
  return { kind: 'viewing', photoId: state.photoId, ...(pose && { draft: pose }) };
};

const requestOf = (state: PhotoFocus) => (state.kind === 'capturing' ? state.requestId : undefined);

const cameraOf = (state: PhotoFocus) => state.kind === 'capturing' && state.camera;

export function photoFocusReducer(state: PhotoFocus, action: PhotoFocusAction): PhotoFocus {
  switch (action.type) {
    case 'select':
      return select(state, action.photoId);
    case 'view':
      return view(state, action.on);
    case 'draft':
      return draft(state, action.pose);
    case 'choose':
      if (action.requestId === undefined && state.kind !== 'capturing') return state;
      if (action.requestId === requestOf(state) && state.kind === 'capturing') return state;
      return capturing(action.requestId, cameraOf(state));
    case 'camera':
      if (!action.open && !cameraOf(state)) return state;
      if (action.open && cameraOf(state)) return state;
      return capturing(requestOf(state), action.open);
    case 'leave':
      return view(state, false);
  }
}

export const focusedPhotoId = (state: PhotoFocus) =>
  state.kind === 'selected' || state.kind === 'viewing' ? state.photoId : undefined;

export function usePhotoFocus() {
  const [state, dispatch] = useReducer(photoFocusReducer, NO_FOCUS);
  const actions = useMemo(
    () => ({
      select: (photoId: string | undefined) => dispatch({ type: 'select', photoId }),
      view: (on: boolean) => dispatch({ type: 'view', on }),
      setDraft: (pose: PhotoPose | undefined) => dispatch({ type: 'draft', pose }),
      choose: (requestId: string | undefined) => dispatch({ type: 'choose', requestId }),
      camera: (open: boolean) => dispatch({ type: 'camera', open }),
      leave: () => dispatch({ type: 'leave' }),
    }),
    [],
  );
  return {
    focus: state,
    photoId: focusedPhotoId(state),
    viewing: state.kind === 'viewing',
    draft: state.kind === 'viewing' ? state.draft : undefined,
    requestId: requestOf(state),
    cameraOpen: cameraOf(state),
    ...actions,
  };
}
