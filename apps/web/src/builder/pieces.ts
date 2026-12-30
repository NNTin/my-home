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

type Pier = NonNullable<PieceContext['pier']>;

const reaches = (reach: number | undefined, gap: number) =>
  reach !== undefined && reach >= gap / 2 - 1e-9;

export function pierOf(
  opening: Opening,
  others: readonly Opening[],
  rodReach: (other: Opening) => number | undefined = () => undefined,
): Pier | undefined {
  const [from, to] = [opening.offset.value, opening.offset.value + opening.width.value];
  const rest = others.filter((o) => o !== opening);
  const nearest = (gapOf: (o: Opening) => number) =>
    rest
      .map((o) => ({ o, gap: gapOf(o) }))
      .filter(({ gap }) => gap >= 0)
      .sort((a, b) => a.gap - b.gap)[0];
  const before = nearest((o) => from - o.offset.value - o.width.value);
  const after = nearest((o) => o.offset.value - to);
  if (!before && !after) return undefined;
  return {
    ...(before && { before: before.gap / 2 }),
    ...(after && { after: after.gap / 2 }),
    ...(before && reaches(rodReach(before.o), before.gap) && { rodBefore: true }),
    ...(after && reaches(rodReach(after.o), after.gap) && { rodAfter: true }),
  };
}

export const ceilingInside =
  (model: HomeModel, levelId: string, [sx, sz]: Vec2, [dx, dz]: Vec2, thickness: number) =>
  (at: number, out: number) =>
  (reach: number) => {
    const r = out * (thickness / 2 + reach);
    return ceilingHeightAt(model, levelId, sx + dx * at + dz * r, sz + dz * at - dx * r);
  };

const rodReachOf = (overrides: PieceOverrides | undefined) => (other: Opening) => {
  const { values } = pieceUse(other.typeId, other.id, overrides);
  if (String(values.curtain ?? 'none') === 'none') return undefined;
  return Number(values.curtainRodReach);
};

export const openingContext = (
  opening: Opening,
  wallDepth: number,
  outside: 1 | -1,
  clearInside: (at: number, out: number) => (reach: number) => number | undefined,
  others: readonly Opening[] = [],
  overrides?: PieceOverrides,
): PieceContext => {
  const heightAt = clearInside(opening.offset.value + opening.width.value / 2, outside);
  const top = opening.sill.value + opening.height.value;
  const clearHeight = heightAt(BOX.nearest);
  const step = ceilingStepOf(heightAt);
  const pier = pierOf(opening, others, rodReachOf(overrides));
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
