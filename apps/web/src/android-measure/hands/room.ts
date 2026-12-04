import type { Grabbable } from './geometry';

export const CUBE_SIZE = 0.3;
export const ROOM_HALF = 2.5;
export const WALL_HEIGHT = 2.5;
export const CUBE_AHEAD = 1.6;
export const CUBE_APART = 0.7;
export const MARK_AHEAD = 0.8;
export const DROP_WITHIN_M = 0.1;

export interface FloorSpot {
  readonly x: number;
  readonly z: number;
}

export interface Cube {
  readonly id: number;
  x: number;
  z: number;
  readonly home: FloorSpot;
  readonly mark: FloorSpot;
  at: 'home' | 'mark';
}

export interface Room {
  readonly floorY: number;
  readonly center: FloorSpot;
  readonly forward: FloorSpot;
  readonly right: FloorSpot;
  readonly cubes: Cube[];
}

export function roomAt(floorY: number, viewer: FloorSpot, facing: FloorSpot): Room {
  const length = Math.hypot(facing.x, facing.z);
  const forward = length > 1e-6 ? { x: facing.x / length, z: facing.z / length } : { x: 0, z: -1 };
  const right = { x: -forward.z, z: forward.x };
  const cubes = [-1, 0, 1].map((side, id) => {
    const home = {
      x: viewer.x + forward.x * CUBE_AHEAD + right.x * side * CUBE_APART,
      z: viewer.z + forward.z * CUBE_AHEAD + right.z * side * CUBE_APART,
    };
    const mark = { x: home.x + forward.x * MARK_AHEAD, z: home.z + forward.z * MARK_AHEAD };
    return { id, x: home.x, z: home.z, home, mark, at: 'home' as const };
  });
  return { floorY, center: viewer, forward, right, cubes };
}

export function resetCubes(room: Room) {
  for (const cube of room.cubes) {
    cube.x = cube.home.x;
    cube.z = cube.home.z;
    cube.at = 'home';
  }
}

export const destination = (cube: Cube): FloorSpot => (cube.at === 'home' ? cube.mark : cube.home);

export const targetOf = (tries: number) => tries % 3;

export const distanceTo = (cube: Cube, spot: FloorSpot) =>
  Math.hypot(cube.x - spot.x, cube.z - spot.z);

export const grabbables = (room: Room): Grabbable[] =>
  room.cubes.map((cube) => ({
    id: cube.id,
    x: cube.x,
    y: room.floorY + CUBE_SIZE / 2,
    z: cube.z,
    half: CUBE_SIZE / 2,
  }));

export function corners(room: Room): FloorSpot[] {
  const { center, forward, right } = room;
  return [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ].map(([f, r]) => ({
    x: center.x + (forward.x * f! + right.x * r!) * ROOM_HALF,
    z: center.z + (forward.z * f! + right.z * r!) * ROOM_HALF,
  }));
}
