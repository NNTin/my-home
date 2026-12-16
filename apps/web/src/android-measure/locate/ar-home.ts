import type { HomeActor, HomeModel, ParamValues, Placement } from '@my-home/shared';
import { buildHome, type HomeScene } from '../../builder/buildHome';
import { wholeVisibility, type Visibility } from '../../builder/visibility';
import { furniture } from '../../catalog/furniture';
import { createContext } from '../../editor/operations';
import { toEditorItem } from '../../placements/placementEdits';
import type { FurnitureView } from '../../scene/FurnitureLayer';
import { furnitureViews } from '../../scene/furnitureViews';

export interface ArHomeScene {
  scene: HomeScene;
  visibility: Visibility;
  furniture: FurnitureView[];
  cats: { homeId: string; actors: readonly HomeActor[] } | null;
}

export function arHome(
  home: HomeModel,
  placements: readonly Placement[],
  overrides: ReadonlyMap<string, ParamValues>,
  withCats = false,
): ArHomeScene {
  const scene = buildHome(home, overrides);
  const visibility = { ...wholeVisibility(scene), showRoomNames: false };
  const items = placements.filter((p) => p.trash === null).map(toEditorItem);
  const context = createContext(home, furniture);
  const actors = home.actors ?? [];
  return {
    scene,
    visibility,
    furniture: furnitureViews(context, items, scene, visibility),
    cats: withCats && actors.length > 0 ? { homeId: home.id, actors } : null,
  };
}
