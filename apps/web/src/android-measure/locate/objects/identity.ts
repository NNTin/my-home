import type { ActorId } from '@my-home/shared';
import type { KnownCat } from '@my-home/shared/masks';

export const LATEST = 5;
export const LOOKS_LEAST = 3;
const NEAREST = 3;
export const ALIKE_LEAST = 0.5;
export const ALIKE_KEPT = 0.42;
export const MARGIN = 0.08;
export const AGREEING = 3;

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

interface Likeness {
  actorId: ActorId | null;
  alike: number;
}

const ranked = (likeness: readonly Likeness[]) => [...likeness].sort((a, b) => b.alike - a.alike);

function likenessOf(look: Vector, cats: readonly CatVectors[]): Likeness[] {
  return ranked(
    cats.flatMap(({ actorId, vectors }) => {
      const value = alikeTo(look, vectors);
      return value === null ? [] : [{ actorId, alike: value }];
    }),
  );
}

function decisive(latest: readonly Vector[], cats: readonly CatVectors[]): Likeness | null {
  const newest = latest.at(-1);
  const [best, second] = newest ? likenessOf(newest, cats) : [];
  return best && second && best.alike - second.alike >= MARGIN ? best : null;
}

function agreeing(latest: readonly Vector[], cats: readonly CatVectors[]): Likeness | null {
  const run = latest.slice(-AGREEING);
  if (run.length < AGREEING) return null;
  const nearest = run.map((look) => likenessOf(look, cats));
  const actorId = nearest[0]?.[0]?.actorId;
  const agree = nearest.every(
    ([best, second]) => best && second && best.actorId === actorId && best.alike > second.alike,
  );
  return agree && actorId !== undefined
    ? { actorId, alike: mean(nearest.map(([best]) => best?.alike ?? 0)) }
    : null;
}

function together(latest: readonly Vector[], cats: readonly CatVectors[]): Likeness | null {
  const [best, second] = ranked(
    cats.flatMap(({ actorId, vectors }) => {
      const each = latest.flatMap((look) => alikeTo(look, vectors) ?? []);
      return each.length >= LOOKS_LEAST ? [{ actorId, alike: mean(each) }] : [];
    }),
  );
  return best && best.alike - (second?.alike ?? -1) >= MARGIN ? best : null;
}

export function claimOf(
  looks: readonly Vector[],
  cats: readonly CatVectors[],
  held: ActorId | null = null,
): Claim | null {
  const latest = looks.slice(-LATEST);
  const accepted = (found: Likeness | null): Claim | null => {
    if (!found || found.actorId === null) return null;
    const least = found.actorId === held ? ALIKE_KEPT : ALIKE_LEAST;
    return found.alike >= least ? { actorId: found.actorId, alike: found.alike } : null;
  };
  return (
    accepted(decisive(latest, cats)) ??
    accepted(agreeing(latest, cats)) ??
    accepted(together(latest, cats))
  );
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
