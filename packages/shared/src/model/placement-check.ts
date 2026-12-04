import { catalog } from '../catalog/catalog';
import { effectiveParams } from '../catalog/effective';
import { formatCm } from '../catalog/format';
import type { ParamValues } from '../catalog/params';
import { isOutdoorKind, isPlacedKind, type CatalogType } from '../catalog/types';
import { findCollisions, overlapInHeight, type PlacedFootprint } from './collision';
import { footprintsOf, furnitureSize } from './fit';
import { floorPlan, type FloorPlan, type PlanWall } from './floor-plan';
import { ceilingHeightAt, wallLength, type HomeModel } from './home-model';
import { heightFitIssues, wallBehind, WALL_CONTACT_TOLERANCE } from './mounting';
import { INSIDE_TOLERANCE, isInside, planRoomAt } from './placement-area';
import {
  add,
  centroid,
  convexHull,
  convexOverlap,
  distanceToSegment,
  pointInPolygon,
  rotate,
  scale,
  segmentRectangle,
  sub,
  transform,
  type Vec2,
} from './plan-maths';
import { stairLayout } from './stair-layout';
import type { PlacementMounting } from './userdata';

export const WALL_MOUNT_REACH = 1;
export const CEILING_HANG = 0.05;
export const SUPPORT_TOLERANCE = 0.03;
export const BUILDING_TOLERANCE = 0.01;

const SWING_STEPS = 6;
const NO_OVERRIDES: readonly CheckedOverride[] = [];

export interface CheckedPiece {
  id: string;
  typeId: string;
  levelId: string;
  position: { x: number; z: number };
  rotationY: number;
  mounting?: PlacementMounting | undefined;
  elevation?: number | undefined;
  params: ParamValues;
}

export interface CheckedOverride {
  useId: string;
  params: ParamValues;
}

export type GeometryRule =
  | 'room'
  | 'wall'
  | 'overlap'
  | 'wall-mount'
  | 'ceiling-mount'
  | 'support'
  | 'ceiling'
  | 'ground'
  | 'building'
  | 'opening'
  | 'door-swing';

export interface GeometryIssue {
  pieceId: string;
  typeId: string;
  rule: GeometryRule;
  severity: 'error' | 'warning';
  hits: string[];
  message: string;
}

interface Resolved {
  piece: CheckedPiece;
  type: CatalogType;
  values: ParamValues;
  plan: FloorPlan;
  center: Vec2;
  polygon: Vec2[];
  parts: Vec2[][];
  mounting: PlacementMounting;
  elevation: number;
  bottom: number;
  top: number;
  depth: number;
  open: boolean;
  outdoor: boolean;
  own?: GeometryIssue[];
}

interface DoorZone {
  id: string;
  hole: Vec2[];
  swing: Vec2[] | undefined;
  bottom: number;
  top: number;
}

export interface GeometryCheck {
  issues(
    pieces: readonly CheckedPiece[],
    options?: { overrides?: readonly CheckedOverride[]; only?: string },
  ): GeometryIssue[];
  restingHeights(pieces: readonly CheckedPiece[], piece: CheckedPiece): number[];
  plan(levelId: string): FloorPlan | undefined;
}

const samplesOf = (polygon: Vec2[]): Vec2[] =>
  polygon.flatMap((p, i) => {
    const q = polygon[(i + 1) % polygon.length]!;
    return [p, scale(add(p, q), 0.5)];
  });

function distanceToOutline(point: Vec2, outline: Vec2[]): number {
  let distance = Infinity;
  outline.forEach((a, i) => {
    distance = Math.min(distance, distanceToSegment(point, a, outline[(i + 1) % outline.length]!));
  });
  return distance;
}

const deepInside = (point: Vec2, outline: Vec2[], margin: number) =>
  pointInPolygon(point, outline) && distanceToOutline(point, outline) > margin;

export function reachesInto(polygon: Vec2[], outline: Vec2[], margin = BUILDING_TOLERANCE) {
  const center = centroid(polygon);
  const rings = [1, 0.75, 0.5, 0.25].flatMap((k) =>
    samplesOf(polygon).map((p) => add(center, scale(sub(p, center), k))),
  );
  return (
    [center, ...rings].some((p) => deepInside(p, outline, margin)) ||
    outline.some((p) => deepInside(p, polygon, margin))
  );
}

const overlapsAny = (a: Vec2[][], b: Vec2[][]) => a.some((p) => b.some((q) => convexOverlap(p, q)));

const sharesSpace = (a: CatalogType, b: CatalogType) =>
  (a.sharesSpaceWith ?? []).some((s) => s.with === b.id) ||
  (b.sharesSpaceWith ?? []).some((s) => s.with === a.id);

const named = (r: Resolved) => `${r.piece.id} (${r.type.id})`;

function doorZones(
  model: HomeModel,
  levelId: string,
  overrides: readonly CheckedOverride[],
): DoorZone[] {
  const footprint = model.building.footprint.map((p): Vec2 => [p.x.value, p.z.value]);
  return model.openings.flatMap((o) => {
    const wall = model.walls.find((w) => w.id === o.wallId);
    const length = wall ? wallLength(wall) : 0;
    if (!wall || wall.levelId !== levelId || o.type !== 'door' || length < 1e-9) return [];
    const start: Vec2 = [wall.start.x.value, wall.start.z.value];
    const along = scale(sub([wall.end.x.value, wall.end.z.value], start), 1 / length);
    const across: Vec2 = [-along[1], along[0]];
    const from = add(start, scale(along, o.offset.value));
    const to = add(from, scale(along, o.width.value));
    const zone: DoorZone = {
      id: o.id,
      hole: segmentRectangle(from, to, wall.thickness.value),
      swing: undefined,
      bottom: o.sill.value,
      top: o.sill.value + o.height.value,
    };
    const type = catalog.get(o.typeId);
    if (!type?.allowance?.swing || !('hingeSide' in type.params)) return [zone];
    const { values } = effectiveParams(type, overrides.find((x) => x.useId === o.id)?.params);
    if ('leaf' in values && values.leaf === 'none') return [zone];
    const middle = scale(add(from, to), 0.5);
    const inward = pointInPolygon(
      add(middle, scale(across, wall.thickness.value / 2 + 0.1)),
      footprint,
    );
    const side = 'swingSide' in values ? (values.swingSide === 'right' ? 1 : -1) : inward ? 1 : -1;
    const hinge = values.hingeSide === 'right' ? side : -side;
    const pivot = add(middle, scale(along, (hinge * o.width.value) / 2));
    const closed = scale(along, -hinge * o.width.value);
    const opened = scale(across, side * o.width.value);
    const arc = Array.from({ length: SWING_STEPS + 1 }, (_, i) => {
      const t = (i / SWING_STEPS) * (Math.PI / 2);
      return add(pivot, add(scale(closed, Math.cos(t)), scale(opened, Math.sin(t))));
    });
    return [{ ...zone, swing: [pivot, ...arc] }];
  });
}

function nearestWall(walls: PlanWall[], point: Vec2): { id: string; distance: number } | undefined {
  let best: { id: string; distance: number } | undefined;
  for (const wall of walls) {
    const solid = segmentRectangle(wall.start, wall.end, wall.thickness);
    const distance = pointInPolygon(point, solid) ? 0 : distanceToOutline(point, solid);
    if (!best || distance < best.distance) best = { id: wall.id, distance };
  }
  return best;
}

export function createGeometryCheck(model: HomeModel): GeometryCheck {
  const plans = new Map<string, FloorPlan | undefined>();
  const planOf = (levelId: string) => {
    if (!plans.has(levelId)) plans.set(levelId, floorPlan(model, levelId));
    return plans.get(levelId);
  };
  const buildings = [
    { id: 'the building', outline: model.building.footprint },
    ...(model.outbuildings ?? []).map((o) => ({ id: o.id, outline: o.footprint })),
  ].map((b) => ({ id: b.id, outline: b.outline.map((p): Vec2 => [p.x.value, p.z.value]) }));
  const ground = model.outdoorAreas.map((a) => a.outline.map((p): Vec2 => [p.x.value, p.z.value]));
  const elevationOf = (levelId: string) =>
    model.levels.find((l) => l.id === levelId)?.elevation.value;
  const steps = (model.stairs ?? []).flatMap((stair) => {
    const [from, to] = [elevationOf(stair.levelId), elevationOf(stair.toLevelId)];
    if (from === undefined || to === undefined) return [];
    return stairLayout(stair, to - from).steps.map((s) => ({
      id: stair.id,
      levelId: stair.levelId,
      top: s.top,
      polygon: [s.corners[0]!, s.corners[1]!, s.corners[3]!, s.corners[2]!],
    }));
  });
  const zoneCache = new WeakMap<readonly CheckedOverride[], Map<string, DoorZone[]>>();
  const zonesOf = (levelId: string, overrides: readonly CheckedOverride[]) => {
    let byLevel = zoneCache.get(overrides);
    if (!byLevel) zoneCache.set(overrides, (byLevel = new Map()));
    let zones = byLevel.get(levelId);
    if (!zones) byLevel.set(levelId, (zones = doorZones(model, levelId, overrides)));
    return zones;
  };
  const shapes = new Map<string, { values: ParamValues; local: Vec2[][] }>();

  const resolvedPieces = new WeakMap<CheckedPiece, { resolved: Resolved | undefined }>();
  const resolve = (piece: CheckedPiece): Resolved | undefined => {
    let known = resolvedPieces.get(piece);
    if (!known) resolvedPieces.set(piece, (known = { resolved: resolveNew(piece) }));
    return known.resolved;
  };
  const resolveNew = (piece: CheckedPiece): Resolved | undefined => {
    const type = catalog.get(piece.typeId);
    const plan = planOf(piece.levelId);
    if (!type || !isPlacedKind(type) || !plan) return undefined;
    const key = `${piece.typeId}\u0000${JSON.stringify(piece.params)}`;
    let shape = shapes.get(key);
    if (!shape) {
      const { values } = effectiveParams(type, piece.params);
      shapes.set(key, (shape = { values, local: footprintsOf(type, values) }));
    }
    const size = furnitureSize(shape.values);
    const center: Vec2 = [piece.position.x, piece.position.z];
    const mounting = piece.mounting ?? 'floor';
    const elevation = mounting === 'ceiling' ? 0 : (piece.elevation ?? 0);
    const ceiling = ceilingHeightAt(model, piece.levelId, center[0], center[1]) ?? 0;
    const parts = shape.local.map((local) => transform(local, center, piece.rotationY));
    const bottom = mounting === 'ceiling' ? ceiling - CEILING_HANG : elevation;
    return {
      piece,
      type,
      values: shape.values,
      plan,
      center,
      polygon: parts.length === 1 ? parts[0]! : convexHull(parts.flat()),
      parts,
      mounting,
      elevation,
      bottom,
      top: mounting === 'ceiling' ? ceiling : bottom + size.height,
      depth: size.depth,
      open: type.footprint === 'none',
      outdoor: isOutdoorKind(type),
    };
  };

  return {
    plan: planOf,
    restingHeights(pieces, piece) {
      const r = resolve(piece);
      if (!r) return [];
      const under = [
        ...pieces
          .filter((p) => p.id !== piece.id && p.levelId === piece.levelId)
          .flatMap((p) => resolve(p) ?? [])
          .filter((s) => !s.open),
        ...steps.filter((s) => s.levelId === piece.levelId),
      ];
      return under
        .filter((s) => overlapsAny('parts' in s ? s.parts : [s.polygon], r.parts))
        .map((s) => s.top);
    },
    issues(pieces, options = {}) {
      const { overrides = NO_OVERRIDES, only } = options;
      const issues: GeometryIssue[] = [];
      const resolved = pieces.flatMap((p) => resolve(p) ?? []);
      const byLevel = new Map<string, Resolved[]>();
      for (const r of resolved) {
        byLevel.set(r.piece.levelId, [...(byLevel.get(r.piece.levelId) ?? []), r]);
      }
      const report = (
        r: Resolved,
        rule: GeometryRule,
        hits: string[],
        message: string,
        severity: GeometryIssue['severity'] = 'error',
      ) =>
        issues.push({
          pieceId: r.piece.id,
          typeId: r.type.id,
          rule,
          severity,
          hits,
          message,
        });

      for (const [levelId, level] of byLevel) {
        const plan = level[0]!.plan;
        const solid = level.filter((r) => !r.open);
        const byId = new Map(level.map((r) => [r.piece.id, r]));
        const collisions = findCollisions(
          solid.map((r): PlacedFootprint => ({
            id: r.piece.id,
            polygon: r.polygon,
            parts: r.parts,
            bottom: r.bottom,
            top: r.top,
          })),
          plan.walls,
        );
        const zones = zonesOf(levelId, overrides);

        for (const r of level) {
          if (only !== undefined && r.piece.id !== only) continue;
          const name = r.type.name.toLowerCase();
          const at = {
            levelId,
            x: r.center[0],
            z: r.center[1],
            rotationY: r.piece.rotationY,
          };

          if (!r.own) {
            const first = issues.length;
            if (r.outdoor) {
              if (!r.parts.every((part) => isInside(ground, part))) {
                report(
                  r,
                  'ground',
                  [],
                  `The ${name} does not stand wholly on the ground of the home's outdoor areas`,
                );
              }
              if (!r.open) {
                const inside = buildings.filter((b) =>
                  r.parts.some((part) => reachesInto(part, b.outline)),
                );
                if (inside.length > 0) {
                  report(
                    r,
                    'building',
                    inside.map((b) => b.id),
                    `The ${name} stands inside the footprint of ${inside.map((b) => b.id).join(', ')}: an outdoor piece stands outside every building`,
                  );
                }
              }
            } else {
              const onFacade =
                r.mounting === 'wall' &&
                !pointInPolygon(r.center, plan.footprint, INSIDE_TOLERANCE);
              const area =
                plan.rooms.length > 0 ? plan.rooms.map((x) => x.outline) : [plan.footprint];
              if (!onFacade && !r.parts.every((part) => isInside(area, part))) {
                const room = planRoomAt(plan, r.center);
                const out = Math.max(
                  ...r.parts
                    .flatMap(samplesOf)
                    .filter((p) => !area.some((a) => pointInPolygon(p, a, INSIDE_TOLERANCE)))
                    .map((p) => Math.min(...area.map((a) => distanceToOutline(p, a)))),
                );
                report(
                  r,
                  'room',
                  room ? [room.id] : [],
                  room
                    ? `The ${name} reaches ${formatCm(out)} out of ${room.name}: its footprint lies wholly inside a room of its level`
                    : `The ${name} stands in no room of level "${levelId}": its footprint lies wholly inside a room of its level`,
                );
              }
              for (const message of heightFitIssues(
                model,
                r.type,
                r.values,
                at,
                r.mounting,
                r.elevation,
              )) {
                report(r, 'ceiling', [], message);
              }
              if (
                r.mounting === 'ceiling' &&
                plan.rooms.length > 0 &&
                !planRoomAt(plan, r.center)
              ) {
                report(
                  r,
                  'ceiling-mount',
                  [],
                  `The ${name} hangs under no ceiling: it is outside every room of level "${levelId}"`,
                );
              }
            }

            if (r.mounting === 'wall' && !wallBehind(model, at, r.depth)) {
              const back = add(r.center, rotate([0, -r.depth / 2], r.piece.rotationY));
              const near = nearestWall(plan.walls, back);
              const reach =
                near && near.distance <= WALL_MOUNT_REACH
                  ? `the nearest wall, ${near.id}, is ${formatCm(near.distance)} from its back`
                  : `no wall is within ${formatCm(WALL_MOUNT_REACH)}`;
              report(
                r,
                'wall-mount',
                near && near.distance <= WALL_MOUNT_REACH ? [near.id] : [],
                `The ${name} hangs on no wall: its back lies against a wall's face (within ${formatCm(WALL_CONTACT_TOLERANCE)}, turned to it); ${reach}`,
              );
            }

            r.own = issues.splice(first);
          }
          issues.push(...r.own);

          if (r.mounting === 'floor' && r.elevation > SUPPORT_TOLERANCE) {
            const carries = (s: { top: number; polygon: Vec2[]; parts?: Vec2[][] }) =>
              Math.abs(s.top - r.bottom) <= SUPPORT_TOLERANCE &&
              overlapsAny(s.parts ?? [s.polygon], r.parts);
            const stands =
              solid.some((s) => s !== r && carries(s)) ||
              steps.some((s) => s.levelId === levelId && carries(s));
            if (!stands) {
              report(
                r,
                'support',
                [],
                `The ${name} floats ${formatCm(r.elevation)} above the floor: a raised piece stands on a worktop, another piece or a stair whose top is at its bottom (within ${formatCm(SUPPORT_TOLERANCE)})`,
              );
            }
          }

          if (r.open) continue;
          const hit = collisions.get(r.piece.id);
          if (hit && hit.wallIds.length > 0) {
            report(
              r,
              'wall',
              hit.wallIds,
              `The ${name} stands in the wall ${hit.wallIds.join(', ')}`,
            );
          }
          const others = (hit?.itemIds ?? [])
            .map((id) => byId.get(id)!)
            .filter((o) => !sharesSpace(r.type, o.type));
          if (others.length > 0) {
            report(
              r,
              'overlap',
              others.map((o) => o.piece.id),
              `The ${name} overlaps ${others.map(named).join(', ')} in plan and height`,
            );
          }

          const range = { id: r.piece.id, polygon: r.polygon, bottom: r.bottom, top: r.top };
          for (const zone of zones) {
            if (!overlapInHeight(range, { ...zone, polygon: zone.hole })) continue;
            if (overlapsAny(r.parts, [zone.hole])) {
              report(
                r,
                'opening',
                [zone.id],
                `The ${name} stands in the opening ${zone.id}`,
                'warning',
              );
            } else if (zone.swing && overlapsAny(r.parts, [zone.swing])) {
              report(
                r,
                'door-swing',
                [zone.id],
                `The ${name} blocks the swing of the door ${zone.id}`,
                'warning',
              );
            }
          }
        }
      }
      return issues;
    },
  };
}

export const geometryErrors = (issues: readonly GeometryIssue[]) =>
  issues.filter((i) => i.severity === 'error');

export const describeGeometryIssue = (
  issue: Pick<GeometryIssue, 'pieceId' | 'typeId' | 'message'> & { rule: string },
) => `${issue.pieceId} (${issue.typeId}), ${issue.rule}: ${issue.message}`;
