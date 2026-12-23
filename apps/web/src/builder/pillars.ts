import {
  CUT_FINISH,
  DEFAULT_FINISHES,
  interiorLevelId,
  pointInPolygon,
  resolveFinish,
  roomFinishes,
  type HomeModel,
  type Pillar,
  type Wall,
} from '@my-home/shared';
import { EPS, rotationFor, toOutline, toVec2 } from '../geom/plan';
import type { Vec2 } from '../geom/types';
import type { WallCuts, WallFace, WallSegment } from './wallTypes';
import { SHELL_DETAIL, type SkirtingDescriptor } from './shellDetail';
import { wallUv } from './wallFaces';

const FACE_PROBE = 0.05;

export function pointInWalls(
  walls: readonly Wall[],
  [x, z]: Vec2,
  levelId: string,
  own?: Wall,
): boolean {
  return walls.some((w) => {
    if (w === own || w.levelId !== levelId) return false;
    const [ax, az] = toVec2(w.start);
    const [bx, bz] = toVec2(w.end);
    const l = Math.hypot(bx - ax, bz - az);
    const along = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l;
    const across = ((x - ax) * (bz - az) - (z - az) * (bx - ax)) / l;
    return along > -EPS && along < l + EPS && Math.abs(across) < w.thickness.value / 2 + EPS;
  });
}

export interface PillarsBuilt {
  walls: WallSegment[];
  wallFaces: WallFace[];
  skirting: SkirtingDescriptor[];
}

interface Side {
  name: 'west' | 'south' | 'east' | 'north';
  start: Vec2;
  dir: Vec2;
  length: number;
  before: number;
}

function sidesOf(p: Pillar): Side[] {
  const [width, depth] = [p.width.value, p.depth.value];
  const [x0, x1] = [p.x.value - width / 2, p.x.value + width / 2];
  const [z0, z1] = [p.z.value - depth / 2, p.z.value + depth / 2];
  return [
    { name: 'west', start: [x0, z0], dir: [0, 1], length: depth, before: 0 },
    { name: 'south', start: [x0, z1], dir: [1, 0], length: width, before: depth },
    { name: 'east', start: [x1, z1], dir: [0, -1], length: depth, before: depth + width },
    { name: 'north', start: [x1, z0], dir: [-1, 0], length: width, before: 2 * depth + width },
  ];
}

export function buildPillars(model: HomeModel, wallCuts: WallCuts | undefined, lift: number) {
  const built: PillarsBuilt = { walls: [], wallFaces: [], skirting: [] };
  const plain = resolveFinish(undefined, { finish: DEFAULT_FINISHES.walls });
  const skirted = interiorLevelId(model);
  for (const p of model.pillars ?? []) {
    const level = model.levels.find((l) => l.id === p.levelId);
    if (!level) continue;
    const base = level.elevation.value;
    const cutTop = wallCuts?.tops.get(p.id);
    const height = Math.min(level.height.value, cutTop ?? Infinity);
    const clad = p.finish && resolveFinish(p.finish, { finish: DEFAULT_FINISHES.walls });
    const rooms = model.rooms.filter((r) => r.levelId === p.levelId);
    const common = {
      wallId: p.id,
      levelId: p.levelId,
      ...(p.apartmentId !== undefined && { apartmentId: p.apartmentId }),
    };
    const sides = sidesOf(p);
    for (const { name, start, dir, length, before } of sides) {
      const [sx, sz] = start;
      const [dx, dz] = dir;
      const at = (along: number, out: number): Vec2 => [
        sx + dx * along - dz * out,
        sz + dz * along + dx * out,
      ];
      const probe = at(length / 2, FACE_PROBE);
      if (pointInWalls(model.walls, probe, p.levelId)) continue;
      const room = rooms.find((r) => pointInPolygon(probe, toOutline(r.outline)));
      const rotationY = rotationFor(dx, dz);
      built.wallFaces.push({
        ...common,
        id: `${p.id}/${name}`,
        part: 'front',
        ...(room && { roomId: room.id }),
        finish: clad ?? (room ? roomFinishes(model, room).walls : plain),
        outline: [
          [0, 0, 0],
          [length, 0, 0],
          [length, height, 0],
          [0, height, 0],
        ],
        holes: [],
        center: [sx, base, sz],
        rotationY,
        uv: wallUv([sx - dx * before, base, sz - dz * before], dir),
      });
      if (clad || !room || p.levelId !== skirted) continue;
      const board = SHELL_DETAIL.skirting;
      const [cx, cz] = at(length / 2, board.depth / 2);
      built.skirting.push({
        ...common,
        id: `${p.id}/skirting:${name}`,
        roomId: room.id,
        finish: board.finish,
        center: [cx, base + (lift + board.height) / 2, cz],
        size: [length + 2 * board.depth, lift + board.height, board.depth],
        rotationY,
      });
    }
    const [west] = sides;
    if (!west) continue;
    const [width, depth] = [p.width.value, p.depth.value];
    const frame = {
      center: [west.start[0], base, west.start[1]] satisfies WallFace['center'],
      rotationY: rotationFor(...west.dir),
    };
    built.wallFaces.push({
      ...common,
      ...frame,
      id: `${p.id}/top`,
      part: 'top',
      finish: cutTop === undefined || !wallCuts ? CUT_FINISH : wallCuts.finish,
      outline: [
        [0, height, 0],
        [depth, height, 0],
        [depth, height, -width],
        [0, height, -width],
      ],
      holes: [],
      uv: wallUv(frame.center, west.dir),
    });
    built.walls.push({
      ...common,
      id: `${p.id}:0:full`,
      kind: 'interior',
      center: [p.x.value, base + height / 2, p.z.value],
      size: [depth, height, width],
      rotationY: frame.rotationY,
    });
  }
  return built;
}
