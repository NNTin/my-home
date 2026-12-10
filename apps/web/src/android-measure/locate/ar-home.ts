import type { HomeModel, ParamValues, Placement } from '@my-home/shared';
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
}

export function arHome(
  home: HomeModel,
  placements: readonly Placement[],
  overrides: ReadonlyMap<string, ParamValues>,
): ArHomeScene {
  const scene = buildHome(home, overrides);
  const visibility = { ...wholeVisibility(scene), showRoomNames: false };
  const items = placements.filter((p) => p.removedAt === null).map(toEditorItem);
  const context = createContext(home, furniture);
  return { scene, visibility, furniture: furnitureViews(context, items, scene, visibility) };
}
