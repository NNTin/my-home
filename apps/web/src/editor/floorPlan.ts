import { wallLength, type HomeModel, type Point } from '@my-home/shared';
import { splitWall } from '../builder/buildHome';
import type { Vec2 } from '../geom/types';
import { add, scale, segmentRectangle, sub } from '../geom/geometry';

export interface PlanRoom {
  id: string;
  name: string;
  apartmentId?: string;
  outline: Vec2[];
}

export interface PlanWall {
  id: string;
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
  levelId: string;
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

  const walls: PlanWall[] = model.walls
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
    levelId,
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
