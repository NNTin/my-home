import type { PhotoPose } from '@my-home/shared';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  focusedPhotoId,
  NO_FOCUS,
  photoFocusReducer,
  usePhotoFocus,
  type PhotoFocus,
  type PhotoFocusAction,
} from './photoFocus';

const run = (state: PhotoFocus, ...actions: PhotoFocusAction[]) =>
  actions.reduce(photoFocusReducer, state);

const pose: PhotoPose = { position: { x: 1, y: 1.5, z: 2 }, yaw: 90, pitch: 0 };

const selected = run(NO_FOCUS, { type: 'select', photoId: 'p1' });
const viewing = run(selected, { type: 'view', on: true });

describe('the photo focus owner', () => {
  it('cannot be viewing without a photo', () => {
    expectTypeOf<{ kind: 'viewing' }>().not.toExtend<PhotoFocus>();
    expectTypeOf<{ kind: 'viewing'; photoId: string }>().toExtend<PhotoFocus>();
    expectTypeOf<{ kind: 'selected'; draft: PhotoPose }>().not.toExtend<PhotoFocus>();
  });

  it('views only a selected photo, and leaving the view keeps it selected', () => {
    expect(viewing).toEqual({ kind: 'viewing', photoId: 'p1' });
    expect(run(NO_FOCUS, { type: 'view', on: true })).toBe(NO_FOCUS);
    expect(run(viewing, { type: 'view', on: false })).toEqual(selected);
    expect(run(viewing, { type: 'leave' })).toEqual(selected);
    expect(run(selected, { type: 'leave' })).toBe(selected);
  });

  it('keeps the view on another photo, and drops the view with the selection', () => {
    expect(run(viewing, { type: 'select', photoId: 'p2' })).toEqual({
      kind: 'viewing',
      photoId: 'p2',
    });
    const cleared = run(viewing, { type: 'select', photoId: undefined });
    expect(cleared).toBe(NO_FOCUS);
    expect(run(cleared, { type: 'select', photoId: 'p2' })).toEqual({
      kind: 'selected',
      photoId: 'p2',
    });
  });

  it('holds a draft pose only while viewing, and drops it with the view', () => {
    const drafted = run(viewing, { type: 'draft', pose });
    expect(drafted).toEqual({ kind: 'viewing', photoId: 'p1', draft: pose });
    expect(run(drafted, { type: 'draft', pose: undefined })).toEqual(viewing);
    expect(run(drafted, { type: 'draft', pose })).toBe(drafted);
    expect(run(selected, { type: 'draft', pose })).toBe(selected);
    expect(run(drafted, { type: 'select', photoId: 'p2' })).toEqual({
      kind: 'viewing',
      photoId: 'p2',
    });
    expect(run(drafted, { type: 'leave' })).toEqual(selected);
  });

  it('leaves the view when the camera opens, and keeps the chosen request', () => {
    const chosen = run(viewing, { type: 'choose', requestId: 'r1' });
    expect(chosen).toEqual({ kind: 'capturing', requestId: 'r1', camera: false });
    const open = run(chosen, { type: 'camera', open: true });
    expect(open).toEqual({ kind: 'capturing', requestId: 'r1', camera: true });
    expect(run(open, { type: 'camera', open: false })).toEqual(chosen);
    expect(run(viewing, { type: 'camera', open: true })).toStrictEqual({
      kind: 'capturing',
      camera: true,
    });
    expect(run(open, { type: 'choose', requestId: undefined })).toEqual({
      kind: 'capturing',
      camera: true,
    });
  });

  it('ends capturing once the camera is shut and no request is chosen', () => {
    const open = run(NO_FOCUS, { type: 'camera', open: true });
    expect(run(open, { type: 'camera', open: false })).toBe(NO_FOCUS);
    const chosen = run(NO_FOCUS, { type: 'choose', requestId: 'r1' });
    expect(run(chosen, { type: 'choose', requestId: undefined })).toBe(NO_FOCUS);
    expect(run(chosen, { type: 'choose', requestId: 'r1' })).toBe(chosen);
    expect(run(open, { type: 'camera', open: true })).toBe(open);
  });

  it('ignores a shut camera and an unchosen request outside capturing', () => {
    expect(run(viewing, { type: 'camera', open: false })).toBe(viewing);
    expect(run(selected, { type: 'choose', requestId: undefined })).toBe(selected);
    expect(run(selected, { type: 'select', photoId: 'p1' })).toBe(selected);
    expect(run(selected, { type: 'select', photoId: 'p2' })).toEqual({
      kind: 'selected',
      photoId: 'p2',
    });
    expect(run(viewing, { type: 'select', photoId: 'p1' })).toBe(viewing);
  });

  it('selects a photo out of capturing', () => {
    const chosen = run(NO_FOCUS, { type: 'choose', requestId: 'r1' });
    const state = run(chosen, { type: 'select', photoId: 'p3' });
    expect(focusedPhotoId(state)).toBe('p3');
    expect(focusedPhotoId(chosen)).toBeUndefined();
  });

  it('exposes the focus and stable actions through its hook', () => {
    const { result } = renderHook(() => usePhotoFocus());
    const { select } = result.current;
    act(() => result.current.select('p1'));
    act(() => result.current.view(true));
    act(() => result.current.setDraft(pose));
    expect(result.current).toMatchObject({ photoId: 'p1', viewing: true, draft: pose });
    act(() => result.current.leave());
    expect(result.current).toMatchObject({ photoId: 'p1', viewing: false, draft: undefined });
    act(() => result.current.view(true));
    act(() => result.current.choose('r1'));
    act(() => result.current.camera(true));
    expect(result.current).toMatchObject({
      photoId: undefined,
      viewing: false,
      requestId: 'r1',
      cameraOpen: true,
    });
    expect(result.current.select).toBe(select);
  });
});
