import { catalog } from '@my-home/shared';
import type { HomeScene } from '../builder/buildHome';
import { curtainOf } from '../curtains/curtainState';
import type { PieceInfo } from '../overlay/FurniturePanel';
import { piecePageHref, type ScenePiece } from '../placements/focus';
import { openingSides } from '../placements/rooms';

export function pieceInfoOf(
  scene: HomeScene,
  piece: ScenePiece | undefined,
  homeId: string,
): PieceInfo | undefined {
  if (!piece) return undefined;
  const opening = scene.openings.find((o) => o.id === piece.id);
  const curtain = curtainOf(opening);
  return {
    name: piece.name,
    typeName: catalog.get(piece.typeId)?.name ?? piece.typeId,
    href: piecePageHref(piece.typeId, homeId, piece.id),
    between: opening ? openingSides(scene, opening) : [],
    ...(curtain && { curtain }),
  };
}
