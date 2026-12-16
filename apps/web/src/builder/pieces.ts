import {
  catalog,
  doorSwing,
  effectiveParams,
  type HomeModel,
  type Opening,
  type ParamValues,
} from '@my-home/shared';
import { pieces } from '../catalog/registry';
import type { Part, PieceContext } from '../catalog/types';

export type PieceOverrides = ReadonlyMap<string, ParamValues>;

export function pieceUse(typeId: string, id: string, overrides: PieceOverrides | undefined) {
  const type = catalog.get(typeId);
  const piece = pieces.get(typeId);
  if (!type || !piece) throw new Error(`Unknown piece type "${typeId}" of ${id}`);
  return { piece, values: effectiveParams(type, overrides?.get(id)).values };
}

export const openingParts = (
  opening: { typeId: string; context: PieceContext },
  values: ParamValues,
): Part[] => pieces.get(opening.typeId)?.parts(values, opening.context) ?? [];

export const openingContext = (
  opening: Opening,
  wallDepth: number,
  outside: 1 | -1,
  clearHeight: number | undefined,
): PieceContext => ({
  width: opening.width.value,
  height: opening.height.value,
  wallDepth,
  sill: opening.sill.value,
  outside,
  ...(clearHeight !== undefined && {
    headroom: Math.max(0, clearHeight - opening.sill.value - opening.height.value),
  }),
});

export function swingOf(model: HomeModel, opening: Opening, overrides: PieceOverrides | undefined) {
  const own = overrides?.get(opening.id);
  const swing = doorSwing(model, opening, own ? [{ useId: opening.id, params: own }] : []);
  return swing ? { swing } : {};
}
