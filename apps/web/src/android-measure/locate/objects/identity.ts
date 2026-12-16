import type { ActorId } from '@my-home/shared';
import type { KnownCat } from '@my-home/shared/masks';

export const LATEST = 5;
export const LOOKS_LEAST = 3;
const NEAREST = 3;
export const ALIKE_LEAST = 0.5;
export const ALIKE_KEPT = 0.42;
export const MARGIN = 0.08;

interface Vector {
  model: string;
  values: readonly number[];
}

export interface CatVectors extends Pick<KnownCat, 'actorId'> {
  vectors: readonly Vector[];
}

export interface Claim {
  actorId: ActorId;
  alike: number;
}

export const alike = (a: Vector, b: Vector): number =>
  a.values.reduce((sum, value, index) => sum + value * (b.values[index] ?? 0), 0);

const mean = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

export function alikeTo(look: Vector, vectors: readonly Vector[]): number | null {
  const nearest = vectors
    .filter(({ model }) => model === look.model)
    .map((vector) => alike(look, vector))
    .sort((a, b) => b - a)
    .slice(0, NEAREST);
  return nearest.length ? mean(nearest) : null;
}

export function claimOf(
  looks: readonly Vector[],
  cats: readonly CatVectors[],
  held: ActorId | null = null,
): Claim | null {
  const latest = looks.slice(-LATEST);
  const [best, second] = cats
    .flatMap(({ actorId, vectors }) => {
      const each = latest.flatMap((look) => alikeTo(look, vectors) ?? []);
      return each.length >= LOOKS_LEAST ? [{ actorId, alike: mean(each) }] : [];
    })
    .sort((a, b) => b.alike - a.alike);
  if (!best || best.actorId === null || best.alike - (second?.alike ?? -1) < MARGIN) return null;
  const { actorId, alike: value } = best;
  return value >= (actorId === held ? ALIKE_KEPT : ALIKE_LEAST) ? { actorId, alike: value } : null;
}

export function mostDifferent<T extends Vector>(vectors: readonly T[], most: number): T[] {
  const kept = [...vectors];
  while (kept.length > most) {
    let closest = { index: 0, alike: -Infinity };
    for (const [index, a] of kept.entries())
      for (const b of kept.slice(index + 1)) {
        const value = alike(a, b);
        if (value > closest.alike) closest = { index, alike: value };
      }
    kept.splice(closest.index, 1);
  }
  return kept;
}
