import type { HomeScene, OpeningDescriptor, RoomFloorDescriptor } from '../builder/buildHome';
import type { Vec3 } from '../geom/types';
import { visibleScene, type Visibility } from '../builder/visibility';
import { pointInPolygon } from '../geom/geometry';

const FLOOR_SLACK = 0.25;
const SIDE_PROBE = 0.35;

export function roomFloorAt(
  scene: HomeScene,
  v: Visibility,
  point: Vec3,
): RoomFloorDescriptor | undefined {
  const [x, y, z] = point;
  return visibleScene(scene, v)
    .roomFloors.filter((r) => Math.abs(r.y - y) <= FLOOR_SLACK && pointInPolygon([x, z], r.outline))
    .sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0];
}

export function roomFocus(room: RoomFloorDescriptor): { center: Vec3; radius: number } {
  const xs = room.outline.map((p) => p[0]);
  const zs = room.outline.map((p) => p[1]);
  const radius =
    Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2;
  return {
    center: [room.labelAt[0], room.y + 1.2, room.labelAt[2]],
    radius: Math.max(radius, 1.5),
  };
}

export function openingSides(scene: HomeScene, opening: OpeningDescriptor): string[] {
  const floors = scene.roomFloors.filter((r) => r.levelId === opening.levelId);
  const [cx, , cz] = opening.center;
  const [nx, nz] = [Math.sin(opening.rotationY), Math.cos(opening.rotationY)];
  const sides = [1, -1].map((s) => {
    const p: [number, number] = [cx + nx * SIDE_PROBE * s, cz + nz * SIDE_PROBE * s];
    return floors.find((r) => pointInPolygon(p, r.outline))?.name;
  });
  if (sides.every((s) => s === undefined)) return [];
  return sides.map((s) => s ?? 'outside');
}
