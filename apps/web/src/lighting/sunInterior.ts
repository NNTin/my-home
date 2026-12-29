import { boxCorners, type HomeScene } from '../builder/buildHome';
import type { Vec3 } from '../geom/types';
import { bakeBlockers, type BlockerSource } from './bakeBlockers';
import { sceneApertures } from './bakeOpenings';
import { lampRooms } from './lamps';
import type { SunInterior } from './sunShadow';

export const INTERIOR_MARGIN = 0.3;

type InteriorScene = Pick<
  HomeScene,
  'roomFloors' | 'levels' | 'walls' | 'openings' | 'roofWindows'
>;

function aroundBox({ center, size }: { center: Vec3; size: Vec3 }): Vec3[] {
  const r = Math.hypot(...size) / 2;
  return [0, 1, 2, 3, 4, 5, 6, 7].map((i): Vec3 => [
    center[0] + (i & 1 ? r : -r),
    center[1] + (i & 2 ? r : -r),
    center[2] + (i & 4 ? r : -r),
  ]);
}

export function sunInterior(scene: InteriorScene): SunInterior | undefined {
  const rooms = lampRooms(scene);
  if (rooms.length === 0) return undefined;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const room of rooms) {
    for (const [x, z] of room.outline) {
      min[0] = Math.min(min[0], x);
      max[0] = Math.max(max[0], x);
      min[2] = Math.min(min[2], z);
      max[2] = Math.max(max[2], z);
    }
    min[1] = Math.min(min[1], room.floor);
    max[1] = Math.max(max[1], room.ceiling);
  }
  const outer = new Set(scene.walls.filter((w) => w.kind === 'exterior').map((w) => w.wallId));
  return {
    rooms,
    min: [min[0] - INTERIOR_MARGIN, min[1] - INTERIOR_MARGIN, min[2] - INTERIOR_MARGIN],
    max: [max[0] + INTERIOR_MARGIN, max[1] + INTERIOR_MARGIN, max[2] + INTERIOR_MARGIN],
    portals: [
      ...scene.openings.filter((o) => outer.has(o.wallId)).map(boxCorners),
      ...scene.roofWindows.map(aroundBox),
    ],
    apertures: sceneApertures(scene.openings, outer),
  };
}

export const furnished = (
  interior: SunInterior | undefined,
  furniture: readonly BlockerSource[],
): SunInterior | undefined => interior && { ...interior, blockers: bakeBlockers(furniture) };
