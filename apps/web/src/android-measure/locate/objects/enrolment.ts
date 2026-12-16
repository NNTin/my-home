import type { HomeActor, HomeId } from '@my-home/shared';
import type { KnownCat } from '@my-home/shared/masks';
import { knownCats, learnCat } from './known-cats';
import type { Look } from './tracks';

export const ENROL_LEAST = 5;

export const ANOTHER = { id: null, name: 'another cat' } as const;

type Cat = Pick<HomeActor, 'id' | 'name'> | typeof ANOTHER;

export class Enrolment {
  private taken: Look | undefined;
  known: readonly KnownCat[];
  private readonly added = new Map<string | null, number>();
  readonly cats: readonly Cat[];
  note = '';

  constructor(
    private readonly homeId: HomeId,
    actors: readonly Pick<HomeActor, 'id' | 'name'>[],
  ) {
    this.cats = actors.length > 0 ? [...actors, ANOTHER] : [];
    this.known = this.read();
  }

  private read(): readonly KnownCat[] {
    return knownCats().filter(
      ({ homeId, actorId }) => homeId === this.homeId && this.cats.some(({ id }) => id === actorId),
    );
  }

  private fresh(looks: readonly Look[]): readonly Look[] {
    return this.taken ? looks.slice(looks.indexOf(this.taken) + 1) : looks;
  }

  offered(looks: readonly Look[] | null): boolean {
    return looks !== null && this.fresh(looks).length >= ENROL_LEAST;
  }

  learn({ id, name }: Cat, looks: readonly Look[] | null): boolean {
    if (!looks || !this.offered(looks)) return false;
    const fresh = this.fresh(looks);
    const cat = learnCat({ homeId: this.homeId, actorId: id, name }, fresh);
    if (!cat) {
      this.note = `${name} could not be kept on this phone`;
      return false;
    }
    this.taken = fresh.at(-1);
    this.known = this.read();
    this.added.set(id, (this.added.get(id) ?? 0) + fresh.length);
    const alone = this.known.length === 1 ? '; show it another cat too, to tell them apart' : '';
    this.note = `${name}: ${cat.vectors.length} looks kept on this phone${alone}`;
    return true;
  }

  report() {
    return this.known.map(({ actorId, name, vectors }) => ({
      actorId,
      name,
      kept: vectors.length,
      added: this.added.get(actorId) ?? 0,
    }));
  }
}
