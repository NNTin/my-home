import { boxCorners, type HomeScene, type OutbuildingDescriptor } from '../builder/buildHome';
import type { Vec3 } from '../geom/types';
import { bakeBlockers, type BlockerSource } from './bakeBlockers';
import { sceneApertures } from './bakeOpenings';
import { lampRooms, type RoomSpace } from './lamps';
import type { SunInterior } from './sunShadow';

export const INTERIOR_MARGIN = 0.3;

type InteriorScene = Pick<
  HomeScene,
  'roomFloors' | 'levels' | 'walls' | 'openings' | 'roofWindows' | 'outbuildings'
>;

const UNDER_ROOF: ReadonlySet<OutbuildingDescriptor['kind']> = new Set(['porch', 'carport']);

const TOUCH = 0.01;

interface Extent {
  min: [number, number, number];
  max: [number, number, number];
}

const extentOf = (points: readonly Vec3[]): Extent => ({
  min: [0, 1, 2].map((a) => Math.min(...points.map((p) => p[a] ?? 0))) as Extent['min'],
  max: [0, 1, 2].map((a) => Math.max(...points.map((p) => p[a] ?? 0))) as Extent['max'],
});

const overlap = (a: Extent, b: Extent, axis: number) =>
  Math.min(a.max[axis] ?? 0, b.max[axis] ?? 0) - Math.max(a.min[axis] ?? 0, b.min[axis] ?? 0) >
  TOUCH;

function towardWalls(space: Extent, walls: readonly Extent[], reach: number): Extent {
  const min: Extent['min'] = [...space.min];
  const max: Extent['max'] = [...space.max];
  for (const [axis, other] of [
    [0, 2],
    [2, 0],
  ] as const) {
    const beside = walls.filter((w) => overlap(w, space, other) && overlap(w, space, 1));
    const [low, high] = [space.min[axis], space.max[axis]];
    if (beside.some((w) => w.min[axis] > high - TOUCH && w.min[axis] < high + reach))
      max[axis] += reach;
    if (beside.some((w) => w.max[axis] < low + TOUCH && w.max[axis] > low - reach))
      min[axis] -= reach;
  }
  return { min, max };
}

export function coveredSpaces(scene: Pick<HomeScene, 'walls' | 'outbuildings'>): RoomSpace[] {
  const outer = scene.walls.filter((w) => w.kind === 'exterior');
  const reach = Math.max(0, ...outer.map((w) => w.size[2]));
  const walls = outer.map((w) => extentOf(boxCorners(w)));
  return scene.outbuildings
    .filter((b) => UNDER_ROOF.has(b.kind) && b.walls.length + b.openings.length > 0)
    .map(({ id, walls: own, openings, roof }) => {
      const floor = Math.min(...[...own, ...openings].map((w) => w.center[1] - w.size[1] / 2));
      const under = extentOf(roof.outline.map(([x, z]): Vec3 => [x, floor, z]));
      under.max[1] = roof.bottom;
      const { min, max } = towardWalls(under, walls, reach);
      return {
        id,
        outline: [
          [min[0], min[2]],
          [max[0], min[2]],
          [max[0], max[2]],
          [min[0], max[2]],
        ],
        floor,
        ceiling: roof.bottom,
      };
    });
}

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
    covered: coveredSpaces(scene),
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
