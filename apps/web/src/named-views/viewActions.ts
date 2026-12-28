import type { Dispatch, SetStateAction } from 'react';
import type { HomeScene } from '../builder/buildHome';
import type { Visibility } from '../builder/visibility';
import type { FrameRequest } from '../placements/focus';
import type { NamedView } from '../views/named';
import type { ShownView } from './namedViews';

type Views = typeof import('../views/render-views');

export interface ViewActionsInput {
  scene: HomeScene;
  views: Views | undefined;
  shown: ShownView | undefined;
  open(view: NamedView, before: Visibility): void;
  leave(): void;
  chosenVisibility: Visibility;
  setVisibility: Dispatch<SetStateAction<Visibility>>;
  setFrame: Dispatch<SetStateAction<(FrameRequest & { key: number }) | undefined>>;
  walking: boolean;
}

export function viewActions({
  scene,
  views,
  shown,
  open,
  leave,
  chosenVisibility,
  setVisibility,
  setFrame,
  walking,
}: ViewActionsInput) {
  const openView = (next: NamedView, camera = true) => {
    if (!views) return;
    open(next, chosenVisibility);
    setVisibility((v) => ({
      ...views.viewVisibility(scene, next),
      showRoomNames: v.showRoomNames,
    }));
    const at = views.viewFrame(scene, next);
    setFrame((f) => ({ ...(camera || !f ? at : { ...f, fov: at.fov }), key: (f?.key ?? 0) + 1 }));
  };
  const showLevel = (v: Visibility) => {
    setVisibility(v);
    leave();
  };
  const chooseLevel = (v: Visibility) => {
    const named = shown?.on ? shown.view : undefined;
    const cutaway = !walking && views?.levelCutaway(scene, named, v.maxLevelIndex);
    if (cutaway) openView(cutaway);
    else showLevel(v);
  };
  return { openView, showLevel, chooseLevel };
}
