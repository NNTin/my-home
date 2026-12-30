import { brandTypeId, catalog } from '@my-home/shared';
import { groundAt, type HomeScene } from '../builder/buildHome';
import type { WallSegment } from '../builder/wallTypes';
import { UNKNOWN_SIZE } from '../catalog/furniture';
import { clearSight, type Sight } from './clearSide';
import type { EditorItem } from '../editor/item';
import { mountHeightOf, typeOf, type EditorContext } from '../editor/operations';
import type { Box, Vec3 } from '../geom/types';
import { roofIndex, showUpTo, type Visibility } from '../builder/visibility';
import { href } from '../routing';

export interface ScenePiece {
  id: string;
  typeId: string;
  name: string;
  kind: 'opening' | 'roof-window' | 'gate';
  levelId?: string;
  apartmentId?: string;
  exterior: boolean;
  center: Vec3;
  radius: number;
  facing?: number;
}

const boxRadius = (b: Box) => Math.hypot(...b.size) / 2;

function sphereOf(boxes: Box[]): { center: Vec3; radius: number } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) {
    const r = boxRadius(b);
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i]!, b.center[i]! - r);
      max[i] = Math.max(max[i]!, b.center[i]! + r);
    }
  }
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  return { center, radius: Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2 };
}

export function scenePieces(scene: HomeScene): Map<string, ScenePiece> {
  const pieces = new Map<string, ScenePiece>();
  const wallKind = new Map(scene.walls.map((w) => [w.wallId, w.kind]));
  for (const o of scene.openings) {
    pieces.set(o.id, {
      id: o.id,
      typeId: o.typeId,
      name: o.name,
      kind: 'opening',
      levelId: o.levelId,
      ...(o.apartmentId !== undefined && { apartmentId: o.apartmentId }),
      exterior: wallKind.get(o.wallId) !== 'interior',
      center: o.center,
      radius: boxRadius(o),
      facing: o.rotationY,
    });
  }
  for (const b of scene.outbuildings) {
    for (const o of b.openings) {
      pieces.set(o.id, {
        id: o.id,
        typeId: o.typeId,
        name: o.name,
        kind: 'opening',
        exterior: true,
        center: o.center,
        radius: boxRadius(o),
        facing: o.rotationY,
      });
    }
  }
  for (const w of scene.roofWindows) {
    pieces.set(w.id, {
      id: w.id,
      typeId: w.typeId,
      name: w.name,
      kind: 'roof-window',
      levelId: w.levelId,
      exterior: true,
      center: w.center,
      radius: Math.hypot(...w.size) / 2,
    });
  }
  for (const f of scene.fences) {
    if (!f.typeId) continue;
    const boxes = [...f.posts, ...f.panels];
    if (boxes.length === 0) continue;
    pieces.set(f.id, {
      id: f.id,
      typeId: f.typeId,
      name: f.name,
      kind: 'gate',
      exterior: true,
      ...sphereOf(boxes),
    });
  }
  return pieces;
}

export interface FrameRequest {
  center: Vec3;
  radius: number;
  from: Vec3;
  fov?: number | undefined;
  extent?: [number, number];
  distance?: number;
  corners?: Vec3[];
}

const DEG = Math.PI / 180;

export interface FocusTarget {
  center: Vec3;
  radius: number;
  exterior: boolean;
  kind?: ScenePiece['kind'];
  levelId?: string;
  facing?: number | undefined;
}

const INSIDE_FROM: [number, number] = [0.55, 0.75];

const SIGHT_REACH = 4;
const ROOM_ELEVATION = 60 * DEG;
const SIGHT_STEP = 0.25;

function outwardOf(
  scene: Pick<HomeScene, 'bounds'>,
  target: FocusTarget,
): [number, number] | undefined {
  if (target.facing === undefined) return undefined;
  const { min, max } = scene.bounds;
  const away = [
    target.center[0] - (min[0] + max[0]) / 2,
    target.center[2] - (min[2] + max[2]) / 2,
  ] as const;
  const normal: [number, number] = [Math.sin(target.facing), Math.cos(target.facing)];
  return normal[0] * away[0] + normal[1] * away[1] < 0 ? [-normal[0], -normal[1]] : normal;
}

function groundHides(
  terrain: HomeScene['terrain'],
  center: Vec3,
  { direction, elevation }: Sight,
): boolean {
  const rise = Math.tan(elevation);
  for (let t = SIGHT_STEP; t <= SIGHT_REACH; t += SIGHT_STEP) {
    const at: [number, number] = [center[0] + direction[0] * t, center[2] + direction[1] * t];
    if (groundAt(terrain, at, -Infinity) > center[1] + rise * t) return true;
  }
  return false;
}

function sightOf(scene: Pick<HomeScene, 'bounds'>, target: FocusTarget): Sight {
  const { min, max } = scene.bounds;
  const [cx, cz] = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2];
  const [dx, dz] = [target.center[0] - cx, target.center[2] - cz];
  const length = Math.hypot(dx, dz);
  const outward = target.exterior && length >= 0.5;
  const [x, z] = outward ? (outwardOf(scene, target) ?? [dx / length, dz / length]) : INSIDE_FROM;
  const norm = Math.hypot(x, z);
  const elevation =
    target.kind === 'roof-window'
      ? 55 * DEG
      : target.exterior && target.kind
        ? 25 * DEG
        : ROOM_ELEVATION;
  return { direction: [x / norm, z / norm], elevation };
}

function sightFor(scene: Parameters<typeof frameFor>[0], target: FocusTarget): Sight {
  const open = sightOf(scene, target);
  const buried =
    target.exterior &&
    scene.terrain !== undefined &&
    groundHides(scene.terrain, target.center, open);
  if (target.exterior && !buried) return open;
  const inside: Sight = buried
    ? { direction: [-open.direction[0], -open.direction[1]], elevation: ROOM_ELEVATION }
    : open;
  const around = scene.walls?.filter((wall) => wall.levelId === target.levelId) ?? [];
  return around.length === 0 ? inside : clearSight(around, target, inside.direction);
}

export function frameFor(
  scene: Pick<HomeScene, 'bounds'> & {
    walls?: readonly WallSegment[];
    terrain?: HomeScene['terrain'];
  },
  target: FocusTarget,
): FrameRequest {
  const { direction, elevation } = sightFor(scene, target);
  return {
    center: target.center,
    radius: target.radius,
    from: [
      direction[0] * Math.cos(elevation),
      Math.sin(elevation),
      direction[1] * Math.cos(elevation),
    ],
  };
}

export const framed =
  (scene: Parameters<typeof frameFor>[0], target: FocusTarget) =>
  (before: { key: number } | undefined): FrameRequest & { key: number } => ({
    ...frameFor(scene, target),
    key: (before?.key ?? 0) + 1,
  });

export function itemTarget(ctx: EditorContext, item: EditorItem, floor: number): FocusTarget {
  const size = typeOf(ctx, item)?.size ?? UNKNOWN_SIZE;
  return {
    center: [item.position.x, floor + mountHeightOf(ctx, item) + size.height / 2, item.position.z],
    radius: Math.hypot(size.width, size.depth, size.height) / 2,
    exterior: false,
    levelId: item.levelId,
  };
}

export function focusVisibility(
  scene: Pick<HomeScene, 'levels'>,
  v: Visibility,
  target: { levelId?: string; apartmentId?: string; kind?: ScenePiece['kind'] },
): Visibility {
  const level = scene.levels.find((l) => l.id === target.levelId);
  if (!level) return v;
  return {
    ...showUpTo(scene, v, target.kind === 'roof-window' ? roofIndex(scene) : level.index),
    hiddenApartments: v.hiddenApartments.filter((id) => id !== target.apartmentId),
  };
}

export function piecePageHref(typeId: string, homeId: string, useId: string): string {
  const kind = catalog.get(typeId)?.kind ?? 'furniture';
  return `${href({ page: 'piece', kind, typeId: brandTypeId(typeId) }, { home: homeId })}#use=${encodeURIComponent(useId)}`;
}
