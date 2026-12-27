import {
  catalog,
  defaultParams,
  furnitureSize,
  isPlacedKind,
  mountingOf,
  type CatalogType,
  type ParamValues,
} from '@my-home/shared';
import { pieces } from '../catalog/registry';
import type { Part, PieceContext } from '../catalog/types';

export const ROOM_SIDE_TO_CAMERA = -1 as const;

export function previewContext(type: CatalogType, values: ParamValues): PieceContext {
  if (isPlacedKind(type)) {
    const { width, height, depth } = furnitureSize(values);
    return { width, height, wallDepth: depth };
  }
  const hole = type.preview ?? { width: 1, height: 1, wallDepth: 0.2 };
  const ctx = { width: hole.width, height: hole.height, wallDepth: hole.wallDepth };
  return type.placement === 'wall' && type.preview
    ? { ...ctx, sill: type.preview.sill, outside: ROOM_SIDE_TO_CAMERA }
    : ctx;
}

export function previewParts(type: CatalogType, values = defaultParams(type)): Part[] {
  return pieces.get(type.id)?.parts(values, previewContext(type, values)) ?? [];
}

export function thumbnailParts(type: CatalogType): Part[] {
  const parts = previewParts(type);
  if (isPlacedKind(type) && mountingOf(type) === 'ceiling') {
    return parts.map((p) => ({
      ...p,
      center: [p.center[0], -p.center[1], -p.center[2]],
      rotationY: -p.rotationY,
      rotationX: (p.rotationX ?? 0) + Math.PI,
    }));
  }
  return parts;
}

export function typeThumbnailParts(typeId: string): Part[] {
  const type = catalog.get(typeId);
  if (!type) throw new Error(`The catalogue has no type ${typeId}`);
  return thumbnailParts(type);
}
