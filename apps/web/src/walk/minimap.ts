import type { HomeScene } from '../builder/buildHome';
import type { Box, Vec2 } from '../geom/types';
import { add, rotate, type DoorSwing, type FloorPlan } from '@my-home/shared';

export interface MinimapLevel {
  levelId: string;
  name: string;
  rooms: { id: string; name: string; outline: Vec2[]; label: Vec2 }[];
  walls: Vec2[][];
  doors: Vec2[][];
  swings: DoorSwing[];
  windows: Vec2[][];
  stairs: { id: string; fromLevelId: string; toLevelId: string; steps: Vec2[][] }[];
  fences: Vec2[][];
  gates: Vec2[][];
  footprint: Vec2[];
  bounds: { min: Vec2; max: Vec2 };
}

export const boxOutline = (box: Box): Vec2[] => {
  const [sx, , sz] = box.size;
  const center: Vec2 = [box.center[0], box.center[2]];
  return (
    [
      [-sx / 2, -sz / 2],
      [sx / 2, -sz / 2],
      [sx / 2, sz / 2],
      [-sx / 2, sz / 2],
    ] as Vec2[]
  ).map((p) => add(rotate(p, box.rotationY), center));
};

const boundsOf = (polygons: Vec2[][]) => {
  const points = polygons.flat();
  if (points.length === 0) return { min: [0, 0] as Vec2, max: [0, 0] as Vec2 };
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[1]);
  return {
    min: [Math.min(...xs), Math.min(...zs)] as Vec2,
    max: [Math.max(...xs), Math.max(...zs)] as Vec2,
  };
};

export function groundLevelId(scene: HomeScene, groundElevation: number): string | undefined {
  return [...scene.levels].sort(
    (a, b) => Math.abs(a.elevation - groundElevation) - Math.abs(b.elevation - groundElevation),
  )[0]?.id;
}

export function minimapLevels(
  scene: HomeScene,
  plans: ReadonlyMap<string, FloorPlan>,
  ground: string | undefined,
): Map<string, MinimapLevel> {
  const levels = new Map<string, MinimapLevel>();
  for (const level of scene.levels) {
    const plan = plans.get(level.id);
    const labels = new Map(
      scene.roomFloors.map((f): [string, Vec2] => [f.roomId, [f.labelAt[0], f.labelAt[2]]]),
    );
    const rooms = (plan?.rooms ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      outline: r.outline,
      label: labels.get(r.id) ?? r.outline[0] ?? [0, 0],
    }));
    const openings = scene.openings.filter((o) => o.levelId === level.id);
    const outdoors = level.id === ground;
    const fences = outdoors ? scene.fences : [];
    const map: MinimapLevel = {
      levelId: level.id,
      name: level.name,
      rooms,
      walls: (plan?.walls ?? []).flatMap((w) => w.solids),
      doors: openings.filter((o) => o.type === 'door' || o.type === 'french-door').map(boxOutline),
      swings: openings.flatMap((o) => o.swing ?? []),
      windows: openings
        .filter((o) => o.type === 'window' || o.type === 'garage-door')
        .map(boxOutline),
      stairs: scene.stairs
        .filter((s) => s.levelId === level.id || s.toLevelId === level.id)
        .map((s) => ({
          id: s.id,
          fromLevelId: s.levelId,
          toLevelId: s.toLevelId,
          steps: s.steps.map(boxOutline),
        })),
      fences: fences.filter((f) => f.kind !== 'gate').flatMap((f) => f.panels.map(boxOutline)),
      gates: fences.filter((f) => f.kind === 'gate').flatMap((f) => f.panels.map(boxOutline)),
      footprint: plan?.footprint ?? [],
      bounds: { min: [0, 0], max: [0, 0] },
    };
    map.bounds = boundsOf([
      map.footprint,
      ...rooms.map((r) => r.outline),
      ...map.walls,
      ...map.stairs.flatMap((s) => s.steps),
      ...map.fences,
      ...map.gates,
    ]);
    levels.set(level.id, map);
  }
  return levels;
}

export type MinimapOrientation = 'heading' | 'north';

export const mapRotation = (orientation: MinimapOrientation, yaw: number, northBearing: number) =>
  orientation === 'heading' ? (yaw * 180) / Math.PI : -northBearing;

export interface MapView {
  center: Vec2;
  scale: number;
  rotation: number;
}

export const MAP_SIZE = 100;

export function toMap(view: MapView, [x, z]: Vec2): Vec2 {
  const r = (view.rotation * Math.PI) / 180;
  const dx = (x - view.center[0]) * view.scale;
  const dz = (z - view.center[1]) * view.scale;
  return [dx * Math.cos(r) - dz * Math.sin(r), dx * Math.sin(r) + dz * Math.cos(r)];
}

export function fromMap(view: MapView, [u, v]: Vec2): Vec2 {
  const r = (-view.rotation * Math.PI) / 180;
  const dx = u * Math.cos(r) - v * Math.sin(r);
  const dz = u * Math.sin(r) + v * Math.cos(r);
  return [view.center[0] + dx / view.scale, view.center[1] + dz / view.scale];
}

export const MAP_MARGIN = 6;
const SMALL_SPAN = 12;

export function mapBox(aspect: number): Vec2 {
  const wide = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  return wide >= 1 ? [MAP_SIZE * wide, MAP_SIZE] : [MAP_SIZE, MAP_SIZE / wide];
}

export const levelPoints = (level: MinimapLevel): Vec2[] => {
  const points = [
    ...level.footprint,
    ...level.rooms.flatMap((r) => r.outline),
    ...level.walls.flat(),
    ...level.stairs.flatMap((s) => s.steps.flat()),
    ...level.fences.flat(),
    ...level.gates.flat(),
  ];
  const { min, max } = level.bounds;
  return points.length > 0 ? points : [min, max];
};

export function fitView(points: readonly Vec2[], rotation: number, [width, height]: Vec2): MapView {
  const turned = { center: [0, 0] as Vec2, scale: 1, rotation };
  const mapped = points.map((p) => toMap(turned, p));
  const us = mapped.map(([u]) => u);
  const vs = mapped.map(([, v]) => v);
  const [minU, maxU, minV, maxV] = [
    Math.min(...us),
    Math.max(...us),
    Math.min(...vs),
    Math.max(...vs),
  ];
  const spanU = Math.max(maxU - minU, 1);
  const spanV = Math.max(maxV - minV, 1);
  return {
    center: fromMap(turned, [(minU + maxU) / 2, (minV + maxV) / 2]),
    scale: Math.min((width - 2 * MAP_MARGIN) / spanU, (height - 2 * MAP_MARGIN) / spanV),
    rotation,
  };
}

export function levelView(
  level: MinimapLevel,
  rotation: number,
  { box, outdoor }: { box: Vec2 | undefined; outdoor: Vec2 | undefined },
): MapView {
  if (box) return fitView(levelPoints(level), rotation, box);
  if (outdoor) return { center: outdoor, scale: MAP_SIZE / SMALL_SPAN, rotation };
  const { min, max } = level.bounds;
  const diagonal = Math.max(4, Math.hypot(max[0] - min[0], max[1] - min[1]) + 1);
  return {
    center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2],
    scale: MAP_SIZE / diagonal,
    rotation,
  };
}

export function screenToMap(
  box: { left: number; top: number; width: number; height: number },
  clientX: number,
  clientY: number,
): Vec2 | undefined {
  const side = Math.min(box.width, box.height);
  if (side <= 0) return undefined;
  const k = MAP_SIZE / side;
  return [(clientX - (box.left + box.width / 2)) * k, (clientY - (box.top + box.height / 2)) * k];
}
