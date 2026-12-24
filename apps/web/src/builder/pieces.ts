import {
  catalog,
  ceilingHeightAt,
  doorSwing,
  effectiveParams,
  type HomeModel,
  type Opening,
  type ParamValues,
} from '@my-home/shared';
import { pieces } from '../catalog/registry';
import type { Part, PieceContext } from '../catalog/types';
import type { Vec2 } from '../geom/types';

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

const BOX = { nearest: 0.1, deepest: 0.6, scan: 0.05, exact: 1e-4 };

export function ceilingStepOf(
  heightAt: (reach: number) => number | undefined,
): { reach: number; height: number } | undefined {
  const low = heightAt(BOX.nearest);
  if (low === undefined) return undefined;
  const higher = (reach: number) => (heightAt(reach) ?? low) > low + 1e-6;
  let [near, far] = [BOX.nearest, BOX.nearest + BOX.scan];
  while (!higher(far)) {
    if (far >= BOX.deepest) return undefined;
    [near, far] = [far, Math.min(BOX.deepest, far + BOX.scan)];
  }
  while (far - near > BOX.exact) {
    const mid = (near + far) / 2;
    if (higher(mid)) far = mid;
    else near = mid;
  }
  return { reach: Math.round(far * 1000) / 1000, height: heightAt(far) ?? low };
}

export function pierOf(
  opening: Opening,
  others: readonly Opening[],
): { before?: number; after?: number } | undefined {
  const [from, to] = [opening.offset.value, opening.offset.value + opening.width.value];
  const half = (gaps: number[]) =>
    gaps.some((gap) => gap >= 0) ? Math.min(...gaps.filter((gap) => gap >= 0)) / 2 : undefined;
  const rest = others.filter((o) => o !== opening);
  const before = half(rest.map((o) => from - o.offset.value - o.width.value));
  const after = half(rest.map((o) => o.offset.value - to));
  if (before === undefined && after === undefined) return undefined;
  return { ...(before !== undefined && { before }), ...(after !== undefined && { after }) };
}

export const ceilingInside =
  (model: HomeModel, levelId: string, [sx, sz]: Vec2, [dx, dz]: Vec2, thickness: number) =>
  (at: number, out: number) =>
  (reach: number) => {
    const r = out * (thickness / 2 + reach);
    return ceilingHeightAt(model, levelId, sx + dx * at + dz * r, sz + dz * at - dx * r);
  };

export const openingContext = (
  opening: Opening,
  wallDepth: number,
  outside: 1 | -1,
  heightAt: (reach: number) => number | undefined,
  others: readonly Opening[] = [],
): PieceContext => {
  const top = opening.sill.value + opening.height.value;
  const clearHeight = heightAt(BOX.nearest);
  const step = ceilingStepOf(heightAt);
  const pier = pierOf(opening, others);
  return {
    width: opening.width.value,
    height: opening.height.value,
    wallDepth,
    sill: opening.sill.value,
    outside,
    ...(clearHeight !== undefined && { headroom: Math.max(0, clearHeight - top) }),
    ...(step && { ceilingStep: { reach: step.reach, headroom: Math.max(0, step.height - top) } }),
    ...(pier && { pier }),
  };
};

export function swingOf(model: HomeModel, opening: Opening, overrides: PieceOverrides | undefined) {
  const own = overrides?.get(opening.id);
  const swing = doorSwing(model, opening, own ? [{ useId: opening.id, params: own }] : []);
  return swing ? { swing } : {};
}
