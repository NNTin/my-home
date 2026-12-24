import {
  wallLength,
  type HomeModel,
  type LevelId,
  type Point,
  type RoomId,
  type WallId,
} from './home-model';
import { solidWalls } from './pillar-walls';
import { add, scale, segmentRectangle, sub, type Vec2 } from './plan-maths';

const EPS = 1e-6;

export interface WallPart {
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
): WallPart[] {
  const spans: WallPart[] = [];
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

export interface PlanRoom {
  id: RoomId;
  name: string;
  apartmentId?: string;
  outline: Vec2[];
}

export interface PlanWall {
  id: WallId;
  kind: 'exterior' | 'interior';
  apartmentId?: string;
  start: Vec2;
  end: Vec2;
  thickness: number;
  solids: Vec2[][];
  spans?: WallSpan[];
}

export interface WallSpan {
  polygon: Vec2[];
  bottom: number;
  top: number;
}

export interface FloorPlan {
  levelId: LevelId;
  levelName: string;
  elevation: number;
  rooms: PlanRoom[];
  walls: PlanWall[];
  footprint: Vec2[];
  outdoor: Vec2[][];
}

const toVec2 = (p: Point): Vec2 => [p.x.value, p.z.value];

export const FURNITURE_HEIGHT = 0.4;

export function floorPlan(model: HomeModel, levelId: string): FloorPlan | undefined {
  const level = model.levels.find((l) => l.id === levelId);
  if (!level) return undefined;
  const openingsByWall = new Map<string, HomeModel['openings']>();
  for (const o of model.openings)
    openingsByWall.set(o.wallId, [...(openingsByWall.get(o.wallId) ?? []), o]);

  const walls: PlanWall[] = solidWalls(model)
    .filter((w) => w.levelId === levelId)
    .map((w) => {
      const start = toVec2(w.start);
      const end = toVec2(w.end);
      const len = wallLength(w);
      const dir = scale(sub(end, start), 1 / len);
      const spans = splitWall(
        len,
        w.height.value,
        (openingsByWall.get(w.id) ?? []).map((o) => ({
          offset: o.offset.value,
          width: o.width.value,
          sill: o.sill.value,
          height: o.height.value,
        })),
      );
      const pieces = spans.map((s) => ({
        polygon: segmentRectangle(
          add(start, scale(dir, s.from)),
          add(start, scale(dir, s.to)),
          w.thickness.value,
        ),
        bottom: s.bottom,
        top: s.top,
      }));
      const solids = pieces.filter((s) => s.bottom < FURNITURE_HEIGHT).map((s) => s.polygon);
      return {
        id: w.id,
        kind: w.kind,
        ...(w.apartmentId !== undefined && { apartmentId: w.apartmentId }),
        start,
        end,
        thickness: w.thickness.value,
        solids,
        spans: pieces,
      };
    });

  return {
    levelId: level.id,
    levelName: level.name,
    elevation: level.elevation.value,
    rooms: model.rooms
      .filter((r) => r.levelId === levelId)
      .map((r) => ({
        id: r.id,
        name: r.name,
        ...(r.apartmentId !== undefined && { apartmentId: r.apartmentId }),
        outline: r.outline.map(toVec2),
      })),
    walls,
    footprint: model.building.footprint.map(toVec2),
    outdoor: model.outdoorAreas.filter((a) => a.kind !== 'road').map((a) => a.outline.map(toVec2)),
  };
}
