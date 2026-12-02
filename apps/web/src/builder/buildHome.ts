import {
  buildingFinishes,
  catalog,
  CUT_FINISH,
  DEFAULT_FINISHES,
  effectiveParams,
  interiorLevelId,
  outbuildingFinishes,
  outdoorAreaFinish,
  resolveFinish,
  roofOf,
  roomFinishes,
  SHELL_FINISHES,
  wallLength,
  type HomeModel,
  type Opening,
  type ParamValues,
  type ResolvedFinish,
  type RoomFinishes,
  type Slope,
  type Wall,
} from '@my-home/shared';
import { gateParts, gateSpec } from '../catalog/gate/swing';
import { numberParam } from '../catalog/parts';
import { pieces } from '../catalog/registry';
import type { Part } from '../catalog/types';
import { pointInPolygon } from '../geom/geometry';
import { fenceLine, fenceSlats, fenceSpec, type FenceSlat } from '../catalog/fence';
import {
  doorReveal,
  gableChimneys,
  gableRoofTrim,
  wallSkirting,
  type ChimneyDescriptor,
  type DetailWall,
  type DoorRevealDescriptor,
  type RoofTrimDescriptor,
  type SkirtingDescriptor,
} from './shellDetail';
import { simplify, wallFaceShapes, wallUv, type WallEnd, type WallFaceShape } from './wallFaces';
import type { Box, Vec2, Vec3 } from '../geom/types';
import type { Gable, ProfileSolid, UvFrame } from './types';
import { EPS, rotationFor, toOutline, toVec2 } from '../geom/plan';
import { buildStair, type StairDescriptor } from './stair';

export { FENCE_BAY } from '../catalog/fence';
export { rotationFor } from '../geom/plan';
export type {
  ChimneyDescriptor,
  DoorRevealDescriptor,
  RoofTrimDescriptor,
  SkirtingDescriptor,
} from './shellDetail';
export { SHELL_DETAIL } from './shellDetail';
export type { WallFacePart } from './wallFaces';
export { buildStair, MAX_RISER, type StairDescriptor } from './stair';

export interface WallSegment extends Box {
  id: string;
  wallId: string;
  levelId: string;
  apartmentId?: string;
  kind: Wall['kind'];
  outline?: Vec2[];
}

export interface WallFace extends WallFaceShape {
  wallId: string;
  levelId: string;
  apartmentId?: string;
  center: Vec3;
  rotationY: number;
  uv: UvFrame;
}

export interface RoofPlaneDescriptor extends ProfileSolid {
  id: string;
  levelId: string;
  finish: ResolvedFinish;
  uv: UvFrame;
}

export interface PieceUse {
  typeId: string;
  name: string;
  values: ParamValues;
  parts: Part[];
}

export interface OpeningDescriptor extends Box, PieceUse {
  id: string;
  wallId: string;
  levelId: string;
  apartmentId?: string;
  type: Opening['type'];
}

export interface PlaneSlope {
  axis: 'x' | 'z';
  from: number;
  to: number;
  high: number;
  low: number;
}

export function slopeY(slope: PlaneSlope, [x, z]: Vec2): number {
  const at = slope.axis === 'x' ? x : z;
  const t = slope.to === slope.from ? 0 : (at - slope.from) / (slope.to - slope.from);
  return slope.high + (slope.low - slope.high) * Math.min(1, Math.max(0, t));
}

export function groundAt(
  terrain: readonly Pick<Prism, 'outline' | 'holes' | 'top' | 'slope'>[],
  point: Vec2,
  fallback: number,
): number {
  let best: number | undefined;
  for (const patch of terrain) {
    if (!pointInPolygon(point, patch.outline) || patch.holes.some((h) => pointInPolygon(point, h)))
      continue;
    const y = patch.slope ? slopeY(patch.slope, point) : patch.top;
    if (best === undefined || y > best) best = y;
  }
  return best ?? fallback;
}

export function resolveSlope(
  outline: Vec2[],
  high: number,
  slope: Slope | undefined,
  lift = 0,
): PlaneSlope | undefined {
  if (!slope) return undefined;
  const axis = slope.towards.endsWith('x') ? 'x' : 'z';
  const values = outline.map(([x, z]) => (axis === 'x' ? x : z));
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const [from, to] = slope.towards.startsWith('+') ? [min, max] : [max, min];
  return { axis, from, to, high: high + lift, low: slope.lowElevation.value + lift };
}

export interface Prism {
  outline: Vec2[];
  holes: Vec2[][];
  bottom: number;
  top: number;
  slope?: PlaneSlope;
}

export interface SlabDescriptor extends Prism {
  id: string;
  levelId: string;
  kind: 'floor' | 'roof';
  finish: ResolvedFinish;
}

export interface CeilingDescriptor extends Prism {
  id: string;
  name: string;
  levelId: string;
  apartmentId?: string;
  finish: ResolvedFinish;
}

export interface Surface {
  outline: Vec2[];
  holes?: Vec2[][];
  y: number;
  slope?: PlaneSlope;
}

export interface RoomFloorDescriptor extends Surface {
  id: string;
  roomId: string;
  name: string;
  levelId: string;
  apartmentId?: string;
  labelAt: Vec3;
  finish: ResolvedFinish;
}

export interface RoomCeilingDescriptor extends Surface {
  id: string;
  roomId: string;
  levelId: string;
  apartmentId?: string;
  finish: ResolvedFinish;
}

export interface TerrainDescriptor extends Prism {
  id: string;
  name: string;
}

export interface OutdoorAreaDescriptor extends Surface {
  id: string;
  name: string;
  kind: HomeModel['outdoorAreas'][number]['kind'];
  ownerApartmentId?: string;
  finish: ResolvedFinish;
}

export interface FenceDescriptor extends Partial<Omit<PieceUse, 'name'>> {
  id: string;
  name: string;
  kind: NonNullable<HomeModel['fences']>[number]['kind'];
  posts: (Box & { id: string })[];
  panels: (Box & { id: string })[];
  slats: FenceSlat[];
}

export interface OutbuildingOpeningDescriptor extends Box, PieceUse {
  id: string;
  type: Opening['type'];
}

export interface OutbuildingDescriptor {
  id: string;
  name: string;
  kind: NonNullable<HomeModel['outbuildings']>[number]['kind'];
  walls: (Box & { id: string })[];
  openings: OutbuildingOpeningDescriptor[];
  roof: Prism & { id: string };
  finishes: { walls: ResolvedFinish; roof: ResolvedFinish };
}

export interface RoofWindowDescriptor extends PieceUse {
  id: string;
  levelId: string;
  center: Vec3;
  size: Vec3;
  rotationY: number;
  tilt: number;
}

export interface LevelInfo {
  id: string;
  name: string;
  index: number;
  elevation: number;
  height: number;
}

export interface ApartmentInfo {
  id: string;
  name: string;
  levelIds: string[];
}

export interface HomeScene {
  levels: LevelInfo[];
  apartments: ApartmentInfo[];
  walls: WallSegment[];
  wallFaces: WallFace[];
  skirting: SkirtingDescriptor[];
  doorReveals: DoorRevealDescriptor[];
  openings: OpeningDescriptor[];
  slabs: SlabDescriptor[];
  ceilings: CeilingDescriptor[];
  roomFloors: RoomFloorDescriptor[];
  roomCeilings: RoomCeilingDescriptor[];
  terrain: TerrainDescriptor[];
  outdoorAreas: OutdoorAreaDescriptor[];
  roofPlanes: RoofPlaneDescriptor[];
  roofTrim: RoofTrimDescriptor[];
  roofWindows: RoofWindowDescriptor[];
  chimneys: ChimneyDescriptor[];
  outbuildings: OutbuildingDescriptor[];
  stairs: StairDescriptor[];
  fences: FenceDescriptor[];
  bounds: { min: Vec3; max: Vec3 };
}

export const SURFACE_OFFSET = 0.01;

const FACE_PROBE = 0.05;
const FACE_MIN = 0.01;

export type PieceOverrides = ReadonlyMap<string, ParamValues>;

function pieceUse(typeId: string, id: string, overrides: PieceOverrides | undefined) {
  const type = catalog.get(typeId);
  const piece = pieces.get(typeId);
  if (!type || !piece) throw new Error(`Unknown piece type "${typeId}" of ${id}`);
  return { piece, values: effectiveParams(type, overrides?.get(id)).values };
}

export function solidPoint(solid: ProfileSolid, [x, y]: Vec2, z = 0): Vec3 {
  const c = Math.cos(solid.rotationY);
  const s = Math.sin(solid.rotationY);
  const [cx, cy, cz] = solid.center;
  return [cx + x * c + z * s, cy + y, cz - x * s + z * c];
}

export function boxCorners(box: Box): Vec3[] {
  const [sx, sy, sz] = box.size;
  const solid = { center: box.center, rotationY: box.rotationY, depth: sz, outline: [] };
  return [-1, 1].flatMap((i) =>
    [-1, 1].flatMap((j) =>
      [-1, 1].map((k) => solidPoint(solid, [(i * sx) / 2, (j * sy) / 2], (k * sz) / 2)),
    ),
  );
}

export function gableOf(model: HomeModel, top: LevelInfo | undefined): Gable | undefined {
  const roof = roofOf(model.building);
  if (roof.type !== 'gable' || !top) return undefined;
  const xs = model.building.footprint.map((p) => p.x.value);
  const zs = model.building.footprint.map((p) => p.z.value);
  const range = (v: number[]): Vec2 => [Math.min(...v), Math.max(...v)];
  const [along, across] = roof.ridgeAxis === 'x' ? [range(xs), range(zs)] : [range(zs), range(xs)];
  return {
    levelId: top.id,
    ridgeAxis: roof.ridgeAxis,
    along,
    across,
    ridge: (across[0] + across[1]) / 2,
    eaveY: top.elevation + roof.kneeWallHeight.value,
    slope: Math.tan((roof.pitch.value * Math.PI) / 180),
    thickness: model.building.roofThickness.value,
    overhang: roof.overhang.value,
  };
}

export const roofUnderside = (g: Gable, across: number) =>
  g.eaveY + ((g.across[1] - g.across[0]) / 2 - Math.abs(across - g.ridge)) * g.slope;

export function gableRoofPlanes(
  g: Gable,
  finish: ResolvedFinish = resolveFinish(undefined, { finish: DEFAULT_FINISHES.roof }),
): RoofPlaneDescriptor[] {
  const half = (g.across[1] - g.across[0]) / 2;
  const reach = half + g.overhang;
  const ridgeY = g.eaveY + half * g.slope;
  const eaveY = g.eaveY - g.overhang * g.slope;
  const t = g.thickness * Math.hypot(1, g.slope);
  const alongMid = (g.along[0] + g.along[1]) / 2;
  const center: Vec3 = g.ridgeAxis === 'x' ? [alongMid, 0, g.ridge] : [g.ridge, 0, alongMid];
  const rotationY = g.ridgeAxis === 'x' ? rotationFor(0, 1) : rotationFor(1, 0);
  const depth = g.along[1] - g.along[0] + 2 * g.overhang;
  return ([-1, 1] as const).map((side) => {
    const solid = { center, rotationY, depth, outline: [] };
    const origin = solidPoint(solid, [side * reach, eaveY + t], -depth / 2);
    const [ex, , ez] = solidPoint(solid, [side * reach, eaveY + t], depth / 2);
    const [rx, ry, rz] = solidPoint(solid, [0, ridgeY + t], -depth / 2);
    const up: Vec3 = [rx - origin[0], ry - origin[1], rz - origin[2]];
    const length = Math.hypot(...up);
    return {
      id: `roof:${side < 0 ? 'min' : 'max'}`,
      levelId: g.levelId,
      center,
      rotationY,
      depth,
      outline: [
        [0, ridgeY],
        [side * reach, eaveY],
        [side * reach, eaveY + t],
        [0, ridgeY + t],
      ],
      finish,
      uv: {
        origin,
        u: [(ex - origin[0]) / depth, 0, (ez - origin[2]) / depth],
        v: [up[0] / length, up[1] / length, up[2] / length],
      },
    };
  });
}

export function clipSpan(
  span: Pick<Span, 'from' | 'to' | 'bottom' | 'top'>,
  ceiling: (t: number) => number,
  kinks: number[],
): Vec2[] | undefined | null {
  const { from, to, bottom, top } = span;
  const base = [from, ...kinks.filter((t) => t > from + EPS && t < to - EPS), to].sort(
    (a, b) => a - b,
  );
  const ts: number[] = [];
  base.forEach((t, i) => {
    ts.push(t);
    const next = base[i + 1];
    if (next === undefined) return;
    for (const level of [bottom, top]) {
      const a = ceiling(t) - level;
      const b = ceiling(next) - level;
      if (a * b < -EPS * EPS) ts.push(t + ((next - t) * a) / (a - b));
    }
  });
  ts.sort((a, b) => a - b);
  if (ts.every((t) => ceiling(t) >= top - EPS)) return undefined;
  if (ts.every((t) => ceiling(t) <= bottom + EPS)) return null;
  const height = (t: number) => Math.min(top, Math.max(bottom, ceiling(t)));
  const points: Vec2[] = [
    [from, bottom],
    [to, bottom],
    ...ts.reverse().map((t): Vec2 => [t, height(t)]),
  ];
  return simplify(points);
}

interface Span {
  part: 'full' | 'below' | 'above';
  from: number;
  to: number;
  bottom: number;
  top: number;
}

export function splitWall(
  length: number,
  height: number,
  openings: { offset: number; width: number; sill: number; height: number }[],
): Span[] {
  const spans: Span[] = [];
  let cursor = 0;
  for (const o of [...openings].sort((a, b) => a.offset - b.offset)) {
    const from = Math.max(o.offset, cursor);
    const to = Math.min(o.offset + o.width, length);
    if (from - cursor > EPS)
      spans.push({ part: 'full', from: cursor, to: from, bottom: 0, top: height });
    if (to - from > EPS) {
      if (o.sill > EPS)
        spans.push({ part: 'below', from, to, bottom: 0, top: Math.min(o.sill, height) });
      const lintel = o.sill + o.height;
      if (height - lintel > EPS)
        spans.push({ part: 'above', from, to, bottom: lintel, top: height });
    }
    cursor = Math.max(cursor, to);
  }
  if (length - cursor > EPS)
    spans.push({ part: 'full', from: cursor, to: length, bottom: 0, top: height });
  return spans;
}

export interface WallCuts {
  tops: ReadonlyMap<string, number>;
  finish: ResolvedFinish;
}

export function buildHome(
  model: HomeModel,
  overrides?: PieceOverrides,
  wallCuts?: WallCuts,
): HomeScene {
  const levels: LevelInfo[] = [...model.levels]
    .sort((a, b) => a.elevation.value - b.elevation.value)
    .map((l, index) => ({
      id: l.id,
      name: l.name,
      index,
      elevation: l.elevation.value,
      height: l.height.value,
    }));
  const levelById = new Map(model.levels.map((l) => [l.id, l]));
  const gable = gableOf(model, levels.at(-1));
  const elevationOf = (levelId: string) => levelById.get(levelId)?.elevation.value ?? 0;

  const walls: WallSegment[] = [];
  const wallFaces: WallFace[] = [];
  const skirting: SkirtingDescriptor[] = [];
  const doorReveals: DoorRevealDescriptor[] = [];
  const openings: OpeningDescriptor[] = [];
  const openingsByWall = new Map<string, Opening[]>();
  for (const o of model.openings)
    openingsByWall.set(o.wallId, [...(openingsByWall.get(o.wallId) ?? []), o]);

  const exteriorFinishes = buildingFinishes(model.building);
  const interiorLevel = interiorLevelId(model);
  const interiorDefaults = roomFinishes(model, { levelId: interiorLevel ?? '' });
  const levelFinishes = (levelId: string): RoomFinishes =>
    levelId === interiorLevel ? interiorDefaults : SHELL_FINISHES;
  const rooms = model.rooms.map((r) => ({
    id: r.id,
    levelId: r.levelId,
    outline: toOutline(r.outline),
    finishes: roomFinishes(model, r),
  }));
  const roomAt = (levelId: string, point: Vec2) =>
    rooms.find((r) => r.levelId === levelId && pointInPolygon(point, r.outline));

  const inWall = (own: Wall, [x, z]: Vec2) =>
    model.walls.some((w) => {
      if (w === own || w.levelId !== own.levelId) return false;
      const [ax, az] = toVec2(w.start);
      const [bx, bz] = toVec2(w.end);
      const l = Math.hypot(bx - ax, bz - az);
      const along = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l;
      const across = ((x - ax) * (bz - az) - (z - az) * (bx - ax)) / l;
      return along > -EPS && along < l + EPS && Math.abs(across) < w.thickness.value / 2 + EPS;
    });

  const plan = toOutline(model.building.footprint);
  for (const wall of model.walls) {
    const [sx, sz] = toVec2(wall.start);
    const [ex, ez] = toVec2(wall.end);
    const length = wallLength(wall);
    const dx = (ex - sx) / length;
    const dz = (ez - sz) / length;
    const rotationY = rotationFor(dx, dz);
    const base = elevationOf(wall.levelId);
    const thickness = wall.thickness.value;
    const at = (along: number, y: number): Vec3 => [sx + dx * along, y, sz + dz * along];
    const common = {
      wallId: wall.id,
      levelId: wall.levelId,
      ...(wall.apartmentId !== undefined && { apartmentId: wall.apartmentId }),
    };

    const wallOpenings = openingsByWall.get(wall.id) ?? [];
    const trim = gable?.levelId === wall.levelId ? roofCeiling(gable, wall, base) : undefined;
    const cutTop = trim ? undefined : wallCuts?.tops.get(wall.id);
    const height = Math.min(wall.height.value, cutTop ?? Infinity);
    const spans = splitWall(
      length,
      height,
      wallOpenings.map((o) => ({
        offset: o.offset.value,
        width: o.width.value,
        sill: o.sill.value,
        height: o.height.value,
      })),
    );

    const corners = rooms
      .filter((r) => r.levelId === wall.levelId)
      .flatMap((r) => r.outline.map(([x, z]) => (x - sx) * dx + (z - sz) * dz))
      .filter((t) => t > FACE_MIN && t < length - FACE_MIN)
      .sort((a, b) => a - b);
    const stops = [0, ...corners, length].filter((t, i, all) => i === 0 || t - all[i - 1]! > EPS);
    const runsOf = (side: 1 | -1) => {
      const reach = side * (thickness / 2 + FACE_PROBE);
      const runs: { from: number; to: number; roomId?: string; finish: ResolvedFinish }[] = [];
      for (let i = 0; i + 1 < stops.length; i++) {
        const [from, to] = [stops[i]!, stops[i + 1]!];
        const mid = (from + to) / 2;
        const probe: Vec2 = [sx + dx * mid - dz * reach, sz + dz * mid + dx * reach];
        const room = roomAt(wall.levelId, probe);
        const finish = room
          ? room.finishes.walls
          : wall.kind === 'exterior' && !pointInPolygon(probe, plan)
            ? exteriorFinishes.facade
            : levelFinishes(wall.levelId).walls;
        const last = runs.at(-1);
        if (last && last.roomId === room?.id && last.finish === finish) last.to = to;
        else runs.push({ from, to, ...(room && { roomId: room.id }), finish });
      }
      return runs;
    };
    const runs = { 1: runsOf(1), [-1]: runsOf(-1) } as Record<1 | -1, ReturnType<typeof runsOf>>;

    spans.forEach((s, i) => {
      const outline = trim && clipSpan(s, trim.ceiling, trim.kinks);
      if (outline === null) return;
      const mid = (s.from + s.to) / 2;
      const midY = (s.bottom + s.top) / 2;
      walls.push({
        ...common,
        id: `${wall.id}:${i}:${s.part}`,
        kind: wall.kind,
        center: at(mid, base + midY),
        size: [s.to - s.from, s.top - s.bottom, thickness],
        rotationY,
        ...(outline && { outline: outline.map(([t, y]): Vec2 => [t - mid, y - midY]) }),
      });
    });

    const coreFinish =
      wall.kind === 'exterior' ? exteriorFinishes.facade : levelFinishes(wall.levelId).walls;
    const endOf = (along: number): WallEnd => {
      const probe: Vec2 = [sx + dx * along, sz + dz * along];
      if (inWall(wall, probe)) return { covered: true };
      const room = roomAt(wall.levelId, probe);
      return room ? { roomId: room.id, finish: room.finishes.walls } : {};
    };
    const start: Vec3 = [sx, base, sz];
    const uv = wallUv(start, [dx, dz]);
    const cuts = wallOpenings.map((o) => ({
      id: o.id,
      from: o.offset.value,
      to: o.offset.value + o.width.value,
      bottom: o.sill.value,
      top: o.sill.value + o.height.value,
    }));
    const ends: [WallEnd, WallEnd] = [endOf(-FACE_PROBE), endOf(length + FACE_PROBE)];
    const cutFinish = cutTop === undefined ? CUT_FINISH : wallCuts!.finish;
    for (const face of wallFaceShapes({
      length,
      height,
      thickness,
      cuts,
      chain: trim
        ? topEdge(length, height, trim.ceiling, trim.kinks)
        : [
            [0, height],
            [length, height],
          ],
      runs,
      ends: cutTop === undefined ? ends : [{ finish: cutFinish }, { finish: cutFinish }],
      finish: coreFinish,
      cutFinish,
    })) {
      wallFaces.push({
        ...face,
        ...common,
        id: `${wall.id}/${face.id}`,
        center: start,
        rotationY,
        uv,
      });
    }

    const detail: DetailWall = {
      id: wall.id,
      levelId: wall.levelId,
      ...(wall.apartmentId !== undefined && { apartmentId: wall.apartmentId }),
      at: (along, y, across = 0) => [
        sx + dx * along - dz * across,
        y,
        sz + dz * along + dx * across,
      ],
      rotationY,
      base,
      length,
      thickness,
    };
    const inside = wall.levelId === interiorLevel;
    if (inside) skirting.push(...wallSkirting(detail, runs, ends, cuts, SURFACE_OFFSET));
    wallOpenings.forEach((o, i) => {
      if ((o.type !== 'door' && o.type !== 'french-door') || o.sill.value > EPS) return;
      const frame = pieceUse(o.typeId, o.id, overrides).values.frameColor;
      const lining = inside && wall.kind === 'interior';
      doorReveals.push(
        doorReveal(
          detail,
          cuts[i]!,
          SURFACE_OFFSET,
          lining ? { color: typeof frame === 'string' ? frame : '#ffffff' } : undefined,
        ),
      );
    });

    const outsideOf = (along: number): 1 | -1 => {
      const [cx, cz] = [sx + dx * along, sz + dz * along];
      const reach = thickness / 2 + 0.1;
      return pointInPolygon([cx - dz * reach, cz + dx * reach], plan) ? -1 : 1;
    };
    const clearHeight = levelById.get(wall.levelId)?.height.value;
    for (const o of wallOpenings) {
      const width = o.width.value;
      const height = o.height.value;
      const { piece, values } = pieceUse(o.typeId, o.id, overrides);
      openings.push({
        ...common,
        id: o.id,
        type: o.type,
        typeId: o.typeId,
        name: o.name,
        values,
        parts: piece.parts(values, {
          width,
          height,
          wallDepth: thickness,
          sill: o.sill.value,
          outside: outsideOf(o.offset.value + width / 2),
          ...(clearHeight !== undefined && {
            headroom: Math.max(0, clearHeight - o.sill.value - height),
          }),
        }),
        center: at(o.offset.value + width / 2, base + o.sill.value + height / 2),
        size: [width, height, thickness],
        rotationY,
      });
    }
  }

  const stairs = (model.stairs ?? []).map((s) =>
    buildStair(s, elevationOf(s.levelId), elevationOf(s.toLevelId)),
  );
  const wellsOf = (levelId: string) =>
    stairs.filter((s) => s.toLevelId === levelId).map((s) => s.well);

  const footprint = toOutline(model.building.footprint);
  const slabs: SlabDescriptor[] = model.levels.map((l) => ({
    id: `${l.id}:floor`,
    levelId: l.id,
    kind: 'floor',
    outline: footprint,
    holes: wellsOf(l.id),
    bottom: l.elevation.value - l.slabThickness.value,
    top: l.elevation.value,
    finish: SHELL_FINISHES.floor,
  }));
  const topLevel = levels.at(-1);
  const roofPlanes = gable ? gableRoofPlanes(gable, exteriorFinishes.roof) : [];
  if (topLevel && !gable) {
    const roofBottom = topLevel.elevation + topLevel.height;
    slabs.push({
      id: 'roof',
      levelId: topLevel.id,
      kind: 'roof',
      outline: footprint,
      holes: [],
      bottom: roofBottom,
      top: roofBottom + model.building.roofThickness.value + SURFACE_OFFSET,
      finish: exteriorFinishes.roof,
    });
  }

  const ceilings: CeilingDescriptor[] = (model.ceilings ?? []).flatMap((c) => {
    const level = levelById.get(c.levelId);
    if (!level) return [];
    const outline = toOutline(c.outline);
    return [
      {
        id: c.id,
        name: c.name,
        levelId: c.levelId,
        ...(c.apartmentId !== undefined && { apartmentId: c.apartmentId }),
        outline,
        holes: [],
        bottom: level.elevation.value + c.height.value,
        top: level.elevation.value + level.height.value - SURFACE_OFFSET,
        finish: (roomAt(c.levelId, centroid(outline))?.finishes ?? levelFinishes(c.levelId))
          .ceiling,
      },
    ];
  });

  const roomFloors: RoomFloorDescriptor[] = model.rooms.map((r, index) => {
    const outline = toOutline(r.outline);
    const y = elevationOf(r.levelId) + SURFACE_OFFSET;
    const [cx, cz] = centroid(outline);
    const holes = wellsOf(r.levelId).filter((well) => inside(centroid(well), outline));
    return {
      id: `${r.id}:floor`,
      roomId: r.id,
      name: r.name,
      levelId: r.levelId,
      ...(r.apartmentId !== undefined && { apartmentId: r.apartmentId }),
      outline,
      ...(holes.length > 0 && { holes }),
      y,
      labelAt: [cx, y, cz],
      finish: rooms[index]!.finishes.floor,
    };
  });

  const roomCeilings: RoomCeilingDescriptor[] = model.rooms.flatMap((r, index) => {
    const level = levelById.get(r.levelId);
    if (!level || gable?.levelId === r.levelId) return [];
    const outline = toOutline(r.outline);
    const holes = stairs
      .filter((s) => s.levelId === r.levelId)
      .map((s) => s.well)
      .filter((well) => inside(centroid(well), outline));
    return [
      {
        id: `${r.id}:ceiling`,
        roomId: r.id,
        levelId: r.levelId,
        ...(r.apartmentId !== undefined && { apartmentId: r.apartmentId }),
        outline,
        ...(holes.length > 0 && { holes }),
        y: level.elevation.value + level.height.value - SURFACE_OFFSET / 2,
        finish: rooms[index]!.finishes.ceiling,
      },
    ];
  });

  const terrain: TerrainDescriptor[] = model.terrain.patches.map((p) => {
    const outline = toOutline(p.outline);
    const slope = resolveSlope(outline, p.elevation.value, p.slope);
    return {
      id: p.id,
      name: p.name,
      outline,
      holes: (p.holes ?? []).map(toOutline),
      bottom: model.terrain.bottomElevation.value,
      top: p.elevation.value,
      ...(slope && { slope }),
    };
  });

  const outdoorAreas: OutdoorAreaDescriptor[] = model.outdoorAreas.map((a) => {
    const outline = toOutline(a.outline);
    const slope = resolveSlope(outline, a.elevation.value, a.slope, SURFACE_OFFSET);
    return {
      id: a.id,
      name: a.name,
      kind: a.kind,
      ...(a.ownerApartmentId !== undefined && { ownerApartmentId: a.ownerApartmentId }),
      outline,
      y: a.elevation.value + SURFACE_OFFSET,
      ...(slope && { slope }),
      finish: outdoorAreaFinish(a),
    };
  });

  const fences = (model.fences ?? []).map((f) => buildFence(f, overrides));
  const outbuildings = (model.outbuildings ?? []).map((b) => buildOutbuilding(b, overrides));
  const roof = roofOf(model.building);
  const roofWindows =
    gable && roof.type === 'gable' ? gableRoofWindows(gable, roof.windows ?? [], overrides) : [];

  return {
    levels,
    apartments: model.apartments.map((a) => ({ id: a.id, name: a.name, levelIds: a.levelIds })),
    walls,
    wallFaces,
    skirting,
    doorReveals,
    openings,
    slabs,
    ceilings,
    roomFloors,
    roomCeilings,
    terrain,
    outdoorAreas,
    roofPlanes,
    roofTrim:
      gable && roofPlanes[0] ? gableRoofTrim(gable, roofPlanes[0], exteriorFinishes.roof) : [],
    roofWindows,
    chimneys:
      gable && roof.type === 'gable'
        ? gableChimneys(gable, roof.chimneys ?? [], exteriorFinishes.facade)
        : [],
    outbuildings,
    stairs,
    fences,
    bounds: boundsOf([
      ...outbuildings.flatMap((b) => b.walls.flatMap(boxCorners)),
      ...roofPlanes.flatMap((r) =>
        r.outline.flatMap((p) => [solidPoint(r, p, -r.depth / 2), solidPoint(r, p, r.depth / 2)]),
      ),
      ...terrain.flatMap((t) => t.outline.map(([x, z]) => [x, t.top, z] as Vec3)),
      ...slabs.flatMap((s) =>
        s.outline.flatMap(
          ([x, z]) =>
            [
              [x, s.bottom, z],
              [x, s.top, z],
            ] as Vec3[],
        ),
      ),
    ]),
  };
}

export function topEdge(
  length: number,
  height: number,
  ceiling: (t: number) => number,
  kinks: number[],
): Vec2[] {
  const base = [0, ...kinks.filter((t) => t > EPS && t < length - EPS), length].sort(
    (a, b) => a - b,
  );
  const ts: number[] = [];
  base.forEach((t, i) => {
    ts.push(t);
    const next = base[i + 1];
    if (next === undefined) return;
    for (const level of [0, height]) {
      const a = ceiling(t) - level;
      const b = ceiling(next) - level;
      if (a * b < -EPS * EPS) ts.push(t + ((next - t) * a) / (a - b));
    }
  });
  return ts.sort((a, b) => a - b).map((t): Vec2 => [t, Math.min(height, ceiling(t))]);
}

function roofCeiling(g: Gable, wall: Wall, base: number) {
  const length = wallLength(wall);
  const dx = (wall.end.x.value - wall.start.x.value) / length;
  const dz = (wall.end.z.value - wall.start.z.value) / length;
  const [u0, du, nu] =
    g.ridgeAxis === 'x' ? [wall.start.z.value, dz, dx] : [wall.start.x.value, dx, dz];
  const w = (wall.thickness.value / 2) * Math.abs(nu);
  const peak = roofUnderside(g, g.ridge);
  const ceiling = (t: number) => Math.min(peak, roofUnderside(g, u0 + du * t) + w * g.slope) - base;
  const kinks = Math.abs(du) < EPS ? [] : [-w, 0, w].map((o) => (g.ridge + o - u0) / du);
  return { ceiling, kinks };
}

export function gableRoofWindows(
  g: Gable,
  windows: NonNullable<Extract<HomeModel['building']['roof'], { type: 'gable' }>['windows']>,
  overrides?: PieceOverrides,
): RoofWindowDescriptor[] {
  const tilt = Math.atan(g.slope);
  const top = g.thickness * Math.hypot(1, g.slope);
  return windows.map((w) => {
    const width = w.width.value;
    const length = w.length.value;
    const { piece, values } = pieceUse(w.typeId, w.id, overrides);
    const thickness = numberParam(values, 'thickness');
    const inset = (w.fromEave.value + length / 2) * Math.cos(tilt);
    const across = w.side === 'max' ? g.across[1] - inset : g.across[0] + inset;
    const along = g.along[0] + w.offset.value + width / 2;
    const y = roofUnderside(g, across) + top + thickness / 2 / Math.cos(tilt);
    const quarter = Math.PI / 2;
    const rotationY =
      g.ridgeAxis === 'x'
        ? w.side === 'max'
          ? 0
          : Math.PI
        : w.side === 'max'
          ? quarter
          : -quarter;
    return {
      id: w.id,
      levelId: g.levelId,
      typeId: w.typeId,
      name: w.name,
      values,
      parts: piece.parts(values, { width, height: length, wallDepth: thickness }),
      center: g.ridgeAxis === 'x' ? [along, y, across] : [across, y, along],
      size: [width, thickness, length],
      rotationY,
      tilt,
    };
  });
}

export function buildOutbuilding(
  b: NonNullable<HomeModel['outbuildings']>[number],
  overrides?: PieceOverrides,
): OutbuildingDescriptor {
  const floor = b.floorElevation.value;
  const height = b.height.value;
  const t = b.wallThickness.value;
  const points = toOutline(b.footprint);
  const walls: OutbuildingDescriptor['walls'] = [];
  const openings: OutbuildingOpeningDescriptor[] = [];
  points.forEach(([sx, sz], edge) => {
    const [ex, ez] = points[(edge + 1) % points.length]!;
    const length = Math.hypot(ex - sx, ez - sz);
    if (length < EPS || b.openEdges?.includes(edge)) return;
    const dx = (ex - sx) / length;
    const dz = (ez - sz) / length;
    const rotationY = rotationFor(dx, dz);
    const at = (along: number, y: number): Vec3 => [
      sx + dx * (along - t / 2),
      y,
      sz + dz * (along - t / 2),
    ];
    const edgeOpenings = (b.openings ?? []).filter((o) => o.edge === edge);
    const spans = splitWall(
      length + t,
      height,
      edgeOpenings.map((o) => ({
        offset: o.offset.value + t / 2,
        width: o.width.value,
        sill: o.sill.value,
        height: o.height.value,
      })),
    );
    spans.forEach((span, i) => {
      walls.push({
        id: `${b.id}:${edge}:${i}:${span.part}`,
        center: at((span.from + span.to) / 2, floor + (span.bottom + span.top) / 2),
        size: [span.to - span.from, span.top - span.bottom, t],
        rotationY,
      });
    });
    for (const o of edgeOpenings) {
      const { piece, values } = pieceUse(o.typeId, o.id, overrides);
      openings.push({
        id: o.id,
        type: o.type,
        typeId: o.typeId,
        name: o.name,
        values,
        parts: piece.parts(values, {
          width: o.width.value,
          height: o.height.value,
          wallDepth: t,
          sill: o.sill.value,
        }),
        center: at(
          t / 2 + o.offset.value + o.width.value / 2,
          floor + o.sill.value + o.height.value / 2,
        ),
        size: [o.width.value, o.height.value, t],
        rotationY,
      });
    }
  });
  return {
    id: b.id,
    name: b.name,
    kind: b.kind,
    walls,
    openings,
    roof: {
      id: `${b.id}:roof`,
      outline: points,
      holes: [],
      bottom: floor + height - b.roofThickness.value,
      top: floor + height + SURFACE_OFFSET,
    },
    finishes: outbuildingFinishes(b),
  };
}

export function centroid(outline: Vec2[]): Vec2 {
  let [area, x, z] = [0, 0, 0];
  outline.forEach(([ax, az], i) => {
    const [bx, bz] = outline[(i + 1) % outline.length]!;
    const cross = ax * bz - bx * az;
    area += cross;
    x += (ax + bx) * cross;
    z += (az + bz) * cross;
  });
  if (Math.abs(area) < EPS) {
    const n = Math.max(outline.length, 1);
    return [
      outline.reduce((sum, p) => sum + p[0], 0) / n,
      outline.reduce((sum, p) => sum + p[1], 0) / n,
    ];
  }
  return [x / (3 * area), z / (3 * area)];
}

function inside([x, z]: Vec2, outline: Vec2[]): boolean {
  let result = false;
  outline.forEach(([ax, az], i) => {
    const [bx, bz] = outline[(i + 1) % outline.length]!;
    if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) result = !result;
  });
  return result;
}

export function buildFence(
  fence: NonNullable<HomeModel['fences']>[number],
  overrides?: PieceOverrides,
): FenceDescriptor {
  const points = toOutline(fence.path);
  const start = fence.elevation.value;
  const end = fence.endElevation?.value ?? start;
  const common = { id: fence.id, name: fence.name, kind: fence.kind };
  if (fence.kind !== 'gate') {
    const line = fenceLine(fence.id, points, fence.height.value, start, end, fenceSpec(fence.kind));
    return { ...common, ...line, slats: fenceSlats(fence.kind, line.panels) };
  }
  if (!fence.typeId) throw new Error(`Gate ${fence.id} has no typeId`);
  const { values } = pieceUse(fence.typeId, fence.id, overrides);
  const line = fenceLine(fence.id, points, fence.height.value, start, end, gateSpec(values));
  return {
    ...common,
    ...line,
    slats: [],
    typeId: fence.typeId,
    values,
    parts: gateParts(values, line),
  };
}

function boundsOf(points: Vec3[]) {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of points) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i]!, p[i]!);
      max[i] = Math.max(max[i]!, p[i]!);
    }
  }
  return points.length ? { min, max } : { min: [0, 0, 0] as Vec3, max: [0, 0, 0] as Vec3 };
}
