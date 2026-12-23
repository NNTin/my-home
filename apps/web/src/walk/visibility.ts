import type { HomeScene } from '../builder/buildHome';
import { roofIndex, type Visibility } from '../builder/visibility';

type WalkView = 'first' | 'third';

export function walkVisibility(
  scene: HomeScene,
  v: Visibility,
  view: WalkView,
  levelId: string | undefined,
): Visibility {
  const level = scene.levels.find((l) => l.id === levelId);
  const whole = { ...v, maxLevelIndex: roofIndex(scene), hiddenLevels: [] };
  if (view === 'first') return { ...whole, hiddenApartments: [], showRoomNames: false };
  return level ? { ...whole, maxLevelIndex: level.index } : whole;
}

export function eyeVisibility(
  scene: HomeScene,
  chosen: Visibility,
  view: WalkView | undefined,
  levelId: string | undefined,
  viewedPhoto: unknown,
  shooting: boolean,
): Visibility {
  if (shooting || viewedPhoto !== undefined)
    return walkVisibility(scene, chosen, 'first', undefined);
  return view ? walkVisibility(scene, chosen, view, levelId) : chosen;
}
