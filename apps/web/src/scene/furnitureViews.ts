import { homePtz } from '@my-home/shared';
import { groundAt, type HomeScene } from '../builder/buildHome';
import type { Vec3 } from '../geom/types';
import type { Visibility } from '../builder/visibility';
import { UNKNOWN_SIZE, unknownParts } from '../catalog/furniture';
import { mountingOfItem, type EditorItem } from '../editor/item';
import { mountHeightOf, typeOf, type EditorContext } from '../editor/operations';
import type { FurnitureView, LooseView } from './FurnitureLayer';
import type { ResolvedFurniture } from '../catalog/furniture';
import type { PlacedCamera } from '../models/ptz-store';

const DEGREES = 180 / Math.PI;

export function looseView(type: ResolvedFurniture | undefined): LooseView | undefined {
  const spec = type?.loose;
  const piece = spec && type.type.plan?.(type.values)[spec.piece];
  if (!spec || !piece) return undefined;
  return {
    center: [Number(type.values[spec.x]), Number(type.values[spec.z])],
    rotationY: Number(type.values[spec.turn]) / DEGREES,
    radius: Math.max(piece.width, piece.depth) / 2,
  };
}

const UNKNOWN_PARTS = unknownParts();

const cameras = new WeakMap<ResolvedFurniture, PlacedCamera>();

export function placedCamera(type: ResolvedFurniture | undefined): PlacedCamera | undefined {
  const capability = type?.type.camera;
  if (!type || !capability) return undefined;
  let camera = cameras.get(type);
  if (!camera) {
    camera = { capability, home: homePtz(capability, type.values) };
    cameras.set(type, camera);
  }
  return camera;
}

export function furnitureViews(
  ctx: EditorContext,
  items: readonly EditorItem[],
  scene: HomeScene,
  visibility: Visibility,
  selectedId?: string,
  colliding?: { has(id: string): boolean },
): FurnitureView[] {
  const levels = new Set(
    scene.levels
      .filter((l) => l.index <= visibility.maxLevelIndex && !visibility.hiddenLevels.includes(l.id))
      .map((l) => l.id),
  );
  const hiddenApartments = new Set(visibility.hiddenApartments);
  return items.flatMap((item) => {
    const p = ctx.plans.get(item.levelId);
    const type = typeOf(ctx, item);
    const outdoor = type?.outdoor ?? false;
    if (!p || (!outdoor && !levels.has(item.levelId))) return [];
    const apartment = p.rooms.find((r) => r.id === item.roomId)?.apartmentId;
    if (apartment !== undefined && hiddenApartments.has(apartment)) return [];
    const base = outdoor
      ? groundAt(scene.terrain, [item.position.x, item.position.z], p.elevation)
      : p.elevation;
    const mounting = mountingOfItem(item);
    const loose = looseView(type);
    const camera = placedCamera(type);
    return [
      {
        id: item.id,
        position: [item.position.x, base + mountHeightOf(ctx, item), item.position.z] as Vec3,
        rotationY: item.rotationY,
        size: type?.size ?? UNKNOWN_SIZE,
        parts: type?.parts ?? UNKNOWN_PARTS,
        ...(type && type.emitters.length > 0 && { emitters: type.emitters }),
        ...(item.roomId !== undefined && { roomId: item.roomId }),
        ...(mounting !== 'floor' && { mounting }),
        ...(loose && { loose }),
        ...(type?.type.model && { model: type.type.model }),
        ...(camera && { camera }),
        selected: item.id === selectedId,
        colliding: colliding?.has(item.id) ?? false,
      },
    ];
  });
}
