import { pointInPolygon, resolveFinish, type Chimney, type ResolvedFinish } from '@my-home/shared';
import type { Gable, ProfileSolid } from './types';
import type { Part } from '../catalog/types';
import type { Box, Vec2, Vec3 } from '../geom/types';
import { EPS } from '../geom/plan';
import type { FaceRun, WallCut, WallEnd } from './wallFaces';

const paint = (tint: string): ResolvedFinish =>
  resolveFinish(undefined, { finish: 'paint.plain', tint });

export const SHELL_DETAIL = {
  skirting: { height: 0.07, depth: 0.012, finish: paint('#b5b2a0') },
  lining: { thickness: 0.015 },
  threshold: { height: 0.01, finish: paint('#9c9a94') },
  strip: {
    width: 0.035,
    rise: 0.002,
    finish: resolveFinish(undefined, { finish: 'metal.brushed', tint: '#b0975c' }),
  },
  eavesBoard: { thickness: 0.025, drop: 0.03, finish: paint('#f1efe9') },
  gutter: {
    radius: 0.07,
    wall: 0.012,
    drop: 0.03,
    segments: 8,
    finish: resolveFinish(undefined, { finish: 'metal.brushed', tint: '#9aa0a3' }),
  },
  ridgeCap: { halfWidth: 0.16, thickness: 0.04 },
  chimney: { sink: 0.05, flue: resolveFinish(undefined, { finish: 'metal.brushed' }) },
} as const;

export interface DetailWall {
  id: string;
  levelId: string;
  apartmentId?: string;
  at: (along: number, y: number, across?: number) => Vec3;
  rotationY: number;
  base: number;
  length: number;
  thickness: number;
}

export interface SkirtingDescriptor extends Box {
  id: string;
  wallId: string;
  roomId: string;
  levelId: string;
  apartmentId?: string;
  finish: ResolvedFinish;
}

export function wallSkirting(
  wall: DetailWall,
  runs: Record<1 | -1, readonly FaceRun[]>,
  ends: readonly [WallEnd, WallEnd],
  cuts: readonly WallCut[],
  lift: number,
): SkirtingDescriptor[] {
  const { height, depth, finish } = SHELL_DETAIL.skirting;
  const tall = lift + height;
  const doors = cuts
    .filter((c) => c.bottom < height)
    .map((c): Vec2 => [c.from, c.to])
    .sort((a, b) => a[0] - b[0]);
  const common = {
    wallId: wall.id,
    levelId: wall.levelId,
    ...(wall.apartmentId !== undefined && { apartmentId: wall.apartmentId }),
    finish,
  };
  const boards: SkirtingDescriptor[] = [];
  for (const side of [1, -1] as const) {
    for (const run of runs[side]) {
      if (run.roomId === undefined) continue;
      let from = run.from;
      const lengths: [number, number][] = [];
      for (const [a, b] of doors) {
        if (b <= from || a >= run.to) continue;
        if (a - from > EPS) lengths.push([from - (from === run.from ? depth : 0), a]);
        from = Math.max(from, b);
      }
      if (run.to - from > EPS)
        lengths.push([from - (from === run.from ? depth : 0), run.to + depth]);
      for (const [a, b] of lengths) {
        boards.push({
          ...common,
          id: `${wall.id}/skirting:${side > 0 ? 'front' : 'back'}-${boards.length}`,
          roomId: run.roomId,
          center: wall.at((a + b) / 2, wall.base + tall / 2, side * (wall.thickness + depth) * 0.5),
          size: [b - a, tall, depth],
          rotationY: wall.rotationY,
        });
      }
    }
  }
  ends.forEach((end, which) => {
    if (end.roomId === undefined) return;
    const along = which === 0 ? -depth / 2 : wall.length + depth / 2;
    boards.push({
      ...common,
      id: `${wall.id}/skirting:${which === 0 ? 'start' : 'end'}`,
      roomId: end.roomId,
      center: wall.at(along, wall.base + tall / 2),
      size: [depth, tall, wall.thickness + 2 * depth],
      rotationY: wall.rotationY,
    });
  });
  return boards;
}

export interface DoorwayFloor {
  id: string;
  roomIndex?: number;
  outline: Vec2[];
  y: number;
  finish: ResolvedFinish;
}

export interface DoorRevealDescriptor {
  id: string;
  openingId: string;
  wallId: string;
  levelId: string;
  apartmentId?: string;
  parts: (Box & {
    id: string;
    part: 'jamb' | 'head' | 'threshold' | 'strip';
    finish: ResolvedFinish;
  })[];
  floors: DoorwayFloor[];
}

export interface DoorwaySide {
  roomIndex?: number;
  finish: ResolvedFinish;
}

export interface DoorLining {
  color: string;
  closedLeafAcross: number;
  floors: readonly [back: DoorwaySide, front: DoorwaySide];
}

export function closedLeafAt(parts: readonly Part[]): number {
  const leaf = parts.filter((p) => p.role === 'leaf');
  return leaf.length === 0 ? 0 : leaf.reduce((sum, p) => sum + p.center[2], 0) / leaf.length;
}

export interface FloorDoor {
  inside: boolean;
  wallKind: string;
  frameColor: unknown;
  closedParts: () => readonly Part[];
  rooms: readonly {
    levelId: string;
    apartmentId?: string | undefined;
    outline: Vec2[];
    finishes: { floor: ResolvedFinish };
  }[];
  levelFinishes: (levelId: string) => { floor: ResolvedFinish };
}

export function floorDoorReveals(
  wall: DetailWall,
  door: WallCut,
  lift: number,
  opening: { type: string; sill: { value: number } },
  d: FloorDoor,
): DoorRevealDescriptor[] {
  if ((opening.type !== 'door' && opening.type !== 'french-door') || opening.sill.value > EPS)
    return [];
  const sideRoom = (side: 1 | -1) => {
    const [x, , z] = wall.at((door.from + door.to) / 2, 0, side * (wall.thickness / 2 + 0.1));
    return d.rooms.findIndex(
      (r) => r.levelId === wall.levelId && pointInPolygon([x, z], r.outline),
    );
  };
  const owner =
    wall.apartmentId ??
    ([-1, 1] as const).map((s) => d.rooms[sideRoom(s)]?.apartmentId).find(Boolean);
  const at = owner === undefined ? wall : { ...wall, apartmentId: owner };
  if (!d.inside || d.wallKind !== 'interior') return [doorReveal(at, door, lift, undefined)];
  const floorOn = (side: 1 | -1) => {
    const index = sideRoom(side);
    const floor = (d.rooms[index]?.finishes ?? d.levelFinishes(wall.levelId)).floor;
    return index < 0 ? { finish: floor } : { roomIndex: index, finish: floor };
  };
  const lining: DoorLining = {
    color: typeof d.frameColor === 'string' ? d.frameColor : '#ffffff',
    closedLeafAcross: closedLeafAt(d.closedParts()),
    floors: [floorOn(-1), floorOn(1)],
  };
  return [doorReveal(at, door, lift, lining)];
}

export function doorReveal(
  wall: DetailWall,
  door: WallCut,
  lift: number,
  lining: DoorLining | undefined,
): DoorRevealDescriptor {
  const t = SHELL_DETAIL.lining.thickness;
  const width = door.to - door.from;
  const mid = (door.from + door.to) / 2;
  const depth = wall.thickness;
  const part = (
    id: 'jamb-left' | 'jamb-right' | 'head' | 'threshold' | 'strip',
    along: number,
    y: number,
    size: Vec3,
    finish: ResolvedFinish,
    across = 0,
  ) => ({
    id: `${door.id}/${id}`,
    part: id === 'jamb-left' || id === 'jamb-right' ? ('jamb' as const) : id,
    finish,
    center: wall.at(along, wall.base + y, across),
    size,
    rotationY: wall.rotationY,
  });
  const common = {
    id: `${door.id}/reveal`,
    openingId: door.id,
    wallId: wall.id,
    levelId: wall.levelId,
    ...(wall.apartmentId !== undefined && { apartmentId: wall.apartmentId }),
  };
  if (!lining) {
    const sill = lift + SHELL_DETAIL.threshold.height;
    const threshold = SHELL_DETAIL.threshold.finish;
    return {
      ...common,
      parts: [part('threshold', mid, sill / 2, [width, sill, depth], threshold)],
      floors: [],
    };
  }
  const wood = paint(lining.color);
  const strip = SHELL_DETAIL.strip;
  const reach = Math.max(0, depth / 2 - strip.width / 2);
  const leafAt = Math.min(reach, Math.max(-reach, lining.closedLeafAcross));
  const y = wall.base + lift;
  const floor = (side: 'back' | 'front', from: number, to: number): DoorwayFloor => {
    const corners: Vec2[] = [
      [door.from, from],
      [door.to, from],
      [door.to, to],
      [door.from, to],
    ];
    return {
      id: `${door.id}/floor-${side}`,
      outline: corners.map(([along, across]): Vec2 => {
        const [x, , z] = wall.at(along, y, across);
        return [x, z];
      }),
      y,
      ...lining.floors[side === 'back' ? 0 : 1],
    };
  };
  const top = lift + strip.rise;
  return {
    ...common,
    parts: [
      part('jamb-left', door.from + t / 2, door.top / 2, [t, door.top, depth], wood),
      part('jamb-right', door.to - t / 2, door.top / 2, [t, door.top, depth], wood),
      part('head', mid, door.top - t / 2, [width - 2 * t, t, depth], wood),
      part('strip', mid, top / 2, [width - 2 * t, top, strip.width], strip.finish, leafAt),
    ],
    floors: [
      floor('back', -depth / 2, leafAt - strip.width / 2),
      floor('front', leafAt + strip.width / 2, depth / 2),
    ],
  };
}

export interface RoofTrimDescriptor extends ProfileSolid {
  id: string;
  part: 'eaves-board' | 'gutter' | 'ridge-cap';
  levelId: string;
  finish: ResolvedFinish;
}

export function gableRoofTrim(
  g: Gable,
  frame: Pick<ProfileSolid, 'center' | 'rotationY' | 'depth'>,
  roof: ResolvedFinish,
): RoofTrimDescriptor[] {
  const half = (g.across[1] - g.across[0]) / 2;
  const reach = half + g.overhang;
  const eaveY = g.eaveY - g.overhang * g.slope;
  const t = g.thickness * Math.hypot(1, g.slope);
  const top = (x: number) => g.eaveY + (half - Math.abs(x)) * g.slope + t;
  const { eavesBoard, gutter, ridgeCap } = SHELL_DETAIL;
  const trim = (
    id: string,
    part: RoofTrimDescriptor['part'],
    finish: ResolvedFinish,
    outline: Vec2[],
  ): RoofTrimDescriptor => ({
    ...frame,
    id: `roof:${id}`,
    part,
    levelId: g.levelId,
    finish,
    outline,
  });

  const { halfWidth: w, thickness: c } = ridgeCap;
  const result = [
    trim('ridge-cap', 'ridge-cap', roof, [
      [-w, top(w)],
      [0, top(0)],
      [w, top(w)],
      [w, top(w) + c],
      [0, top(0) + c],
      [-w, top(w) + c],
    ]),
  ];
  for (const side of [-1, 1] as const) {
    const name = side < 0 ? 'min' : 'max';
    const [x0, x1] = [side * reach, side * (reach + eavesBoard.thickness)];
    result.push(
      trim(`eaves-board:${name}`, 'eaves-board', eavesBoard.finish, [
        [x0, eaveY - eavesBoard.drop],
        [x1, eaveY - eavesBoard.drop],
        [x1, eaveY + t],
        [x0, eaveY + t],
      ]),
    );
    const cx = x1 + side * gutter.radius;
    const cy = eaveY + t - gutter.drop;
    const arc = (r: number) =>
      Array.from({ length: gutter.segments + 1 }, (_, k): Vec2 => {
        const a = Math.PI + (Math.PI * k) / gutter.segments;
        return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
      });
    result.push(
      trim(`gutter:${name}`, 'gutter', gutter.finish, [
        ...arc(gutter.radius),
        ...arc(gutter.radius - gutter.wall).reverse(),
      ]),
    );
  }
  return result;
}

export interface ChimneyDescriptor {
  id: string;
  name: string;
  levelId: string;
  stack: Box;
  flues: { id: string; center: Vec3; diameter: number; height: number }[];
  finish: ResolvedFinish;
  flueFinish: ResolvedFinish;
}

export function gableChimneys(
  g: Gable,
  chimneys: readonly Chimney[],
  facade: ResolvedFinish,
): ChimneyDescriptor[] {
  const half = (g.across[1] - g.across[0]) / 2;
  const t = g.thickness * Math.hypot(1, g.slope);
  const top = (across: number) => g.eaveY + (half - Math.abs(across - g.ridge)) * g.slope + t;
  return chimneys.map((c) => {
    const [x, z, w, d] = [c.x.value, c.z.value, c.width.value, c.depth.value];
    const [u, du] = g.ridgeAxis === 'x' ? [z, d] : [x, w];
    const bottom = Math.min(top(u - du / 2), top(u + du / 2)) - SHELL_DETAIL.chimney.sink;
    const height = c.top.value - bottom;
    return {
      id: c.id,
      name: c.name,
      levelId: g.levelId,
      stack: { center: [x, bottom + height / 2, z], size: [w, height, d], rotationY: 0 },
      flues: (c.flues ?? []).map((f, i) => {
        const rise = f.top.value - c.top.value;
        return {
          id: `${c.id}:flue:${i}`,
          center: [f.x.value, c.top.value + rise / 2, f.z.value] as Vec3,
          diameter: f.diameter.value,
          height: rise,
        };
      }),
      finish: c.finish ? resolveFinish(c.finish, { finish: 'render.facade' }) : facade,
      flueFinish: SHELL_DETAIL.chimney.flue,
    };
  });
}
