import {
  KNOWN_CAT_VECTORS,
  KNOWN_CATS_VERSION,
  StoredKnownCats,
  type KnownCat,
} from '@my-home/shared/masks';
import { readStored, storedValue, writeStored } from '../../../storage/stored';
import { mostDifferent } from './identity';
import type { Look } from './tracks';

export const KNOWN_CATS_KEY = 'my-home.known-cats';

export const knownCats = (): readonly KnownCat[] =>
  storedValue(readStored(KNOWN_CATS_KEY, StoredKnownCats))?.value ?? [];

type Cat = Pick<KnownCat, 'homeId' | 'actorId'>;

const write = (value: KnownCat[]): boolean =>
  writeStored(KNOWN_CATS_KEY, StoredKnownCats, { v: KNOWN_CATS_VERSION, value });

const others = ({ homeId, actorId }: Cat) =>
  knownCats().filter((cat) => cat.homeId !== homeId || cat.actorId !== actorId);

export function learnCat(
  cat: Cat & Pick<KnownCat, 'name'>,
  looks: readonly Look[],
): KnownCat | null {
  const model = looks.at(-1)?.model;
  if (model === undefined) return null;
  const before = knownCats().find(
    ({ homeId, actorId }) => homeId === cat.homeId && actorId === cat.actorId,
  );
  const vectors = [...(before?.vectors ?? []), ...looks]
    .filter((vector) => vector.model === model)
    .map(({ values }) => ({ model, values: [...values] }));
  const { homeId, actorId, name } = cat;
  const known = { homeId, actorId, name, vectors: mostDifferent(vectors, KNOWN_CAT_VECTORS) };
  return write([...others(cat), known]) ? known : null;
}

export const forgetCat = (cat: Cat): boolean => write(others(cat));
