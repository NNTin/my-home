import { useEffect, useEffectEvent, useMemo } from 'react';
import { lensView, lookStore, useLooking, type LensView } from '../cameras/look';
import { usePtz } from '../cameras/ptz-store';
import type { Look } from '../overlay/LookThrough';
import type { FurnitureView } from '../scene/FurnitureLayer';

export interface PhotoView {
  viewing: boolean;
  view(on: boolean): void;
}

export function useLookId(
  walking: boolean,
  photo: PhotoView,
  namedView: unknown,
): string | undefined {
  const looking = useLooking();
  const stopPhoto = useEffectEvent(() => photo.view(false));
  useEffect(() => {
    if (walking && looking !== undefined) lookStore.leave();
  }, [walking, looking]);
  useEffect(() => {
    if (photo.viewing) lookStore.leave();
  }, [photo.viewing]);
  useEffect(() => {
    if (namedView !== undefined) lookStore.leave();
  }, [namedView]);
  useEffect(() => {
    if (looking !== undefined) stopPhoto();
  }, [looking]);
  useEffect(() => () => lookStore.leave(), []);
  return walking ? undefined : looking;
}

export function useLook(views: readonly FurnitureView[], id: string | undefined): Look | undefined {
  const piece = id === undefined ? undefined : views.find((v) => v.id === id);
  const camera = piece?.camera;
  const state = usePtz(id ?? '', camera);
  const [x, y, z] = piece?.position ?? [0, 0, 0];
  const turn = piece?.rotationY ?? 0;
  const gone = id !== undefined && !camera;
  useEffect(() => {
    if (gone) lookStore.leave();
  }, [gone]);
  return useMemo(
    () =>
      id === undefined || !camera || !state
        ? undefined
        : {
            selected: { id, camera },
            view: lensView({ position: [x, y, z], rotationY: turn }, state, camera.capability),
          },
    [id, camera, state, x, y, z, turn],
  );
}

export const shownSelection = (lookId: string | undefined, selectedId: string | undefined) =>
  lookId === undefined ? selectedId : undefined;

export const viewpointOf = <T>(look: Look | undefined, otherwise: T): LensView | T =>
  look ? look.view : otherwise;

export const eyeOf = <T>(photo: T | undefined, lookId: string | undefined) => lookId ?? photo;
