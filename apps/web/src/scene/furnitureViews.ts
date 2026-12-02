import { groundAt, type HomeScene } from '../builder/buildHome';
import type { Vec3 } from '../geom/types';
import type { Visibility } from '../builder/visibility';
import { UNKNOWN_SIZE, unknownParts } from '../catalog/furniture';
import { mountingOfItem, type EditorItem } from '../editor/item';
import { mountHeightOf, typeOf, type EditorContext } from '../editor/operations';
import type { FurnitureView } from './FurnitureLayer';

const UNKNOWN_PARTS = unknownParts();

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
        selected: item.id === selectedId,
        colliding: colliding?.has(item.id) ?? false,
      },
    ];
  });
}
