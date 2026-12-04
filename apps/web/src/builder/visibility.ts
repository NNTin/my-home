import type { HomeScene } from './buildHome';

export interface Visibility {
  maxLevelIndex: number;
  hiddenLevels: string[];
  hiddenApartments: string[];
  hiddenOutdoorAreas: string[];
  showTerrain: boolean;
  showRoomNames: boolean;
}

export const roofIndex = (scene: Pick<HomeScene, 'levels'>) => scene.levels.length;

export const wholeVisibility = (scene: Pick<HomeScene, 'levels'>): Visibility => ({
  maxLevelIndex: roofIndex(scene),
  hiddenLevels: [],
  hiddenApartments: [],
  hiddenOutdoorAreas: [],
  showTerrain: true,
  showRoomNames: true,
});

export function defaultVisibility(scene: Pick<HomeScene, 'levels'>): Visibility {
  const lowest = Math.min(...scene.levels.map((l) => l.index));
  if (scene.levels.length === 0) return { ...wholeVisibility(scene), showRoomNames: false };
  return {
    ...wholeVisibility(scene),
    showRoomNames: false,
    maxLevelIndex: lowest,
    hiddenLevels: scene.levels.filter((l) => l.index !== lowest).map((l) => l.id),
  };
}

export const showUpTo = (
  scene: Pick<HomeScene, 'levels'>,
  v: Visibility,
  index: number,
): Visibility => ({
  ...v,
  maxLevelIndex: index,
  hiddenLevels: v.hiddenLevels.filter(
    (id) => (scene.levels.find((l) => l.id === id)?.index ?? Infinity) > index,
  ),
});

export function visibleScene(scene: HomeScene, v: Visibility): HomeScene {
  const shownLevels = new Set(
    scene.levels
      .filter((l) => l.index <= v.maxLevelIndex && !v.hiddenLevels.includes(l.id))
      .map((l) => l.id),
  );
  const hiddenApartments = new Set(v.hiddenApartments);
  const shown = (item: { levelId: string; apartmentId?: string }) =>
    shownLevels.has(item.levelId) &&
    (item.apartmentId === undefined || !hiddenApartments.has(item.apartmentId));

  const showRoof = v.maxLevelIndex >= roofIndex(scene);
  const ceilingShown = (c: { levelId: string; apartmentId?: string }) => {
    const index = scene.levels.find((l) => l.id === c.levelId)?.index;
    const above = scene.levels.find((l) => l.index === (index ?? Infinity) + 1);
    return shown(c) && (above ? shownLevels.has(above.id) : showRoof);
  };

  return {
    ...scene,
    walls: scene.walls.filter(shown),
    wallFaces: scene.wallFaces.filter((f) => shown(f) && (f.part !== 'top' || !ceilingShown(f))),
    skirting: scene.skirting.filter(shown),
    doorReveals: scene.doorReveals.filter(shown),
    openings: scene.openings.filter(shown),
    roomFloors: scene.roomFloors.filter(shown),
    stairs: scene.stairs.filter(shown),
    slabs: scene.slabs.filter((s) => shownLevels.has(s.levelId) && (s.kind !== 'roof' || showRoof)),
    ceilings: scene.ceilings.filter(ceilingShown),
    roomCeilings: scene.roomCeilings.filter(ceilingShown),
    roofPlanes: showRoof ? scene.roofPlanes.filter((r) => shownLevels.has(r.levelId)) : [],
    roofTrim: showRoof ? scene.roofTrim.filter((r) => shownLevels.has(r.levelId)) : [],
    roofWindows: showRoof ? scene.roofWindows.filter((r) => shownLevels.has(r.levelId)) : [],
    chimneys: showRoof ? scene.chimneys.filter((c) => shownLevels.has(c.levelId)) : [],
    terrain: v.showTerrain ? scene.terrain : [],
    outdoorAreas: scene.outdoorAreas.filter((a) => !v.hiddenOutdoorAreas.includes(a.id)),
  };
}

export interface RoomLabel {
  id: string;
  name: string;
  at: [number, number, number];
}

export function roomLabels(scene: HomeScene, v: Visibility): RoomLabel[] {
  if (!v.showRoomNames || v.maxLevelIndex >= roofIndex(scene)) return [];
  const shown = visibleScene(scene, v);
  const top = scene.levels.findLast((l) => shown.roomFloors.some((r) => r.levelId === l.id));
  return shown.roomFloors
    .filter((r) => r.levelId === top?.id)
    .map((r) => ({ id: r.roomId, name: r.name, at: r.labelAt }));
}

export const toggleId = (list: string[], id: string) =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
