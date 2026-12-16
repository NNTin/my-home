import type { ActorId } from '@my-home/shared';
import type { LiveReading } from '../../../live-feed/publish';
import type { PlanTransform } from '../frame';
import type { Floor } from '../live-pose';
import type { CatVectors } from './identity';
import { placeBox, type PictureFrame } from './position';
import { PERSON_SLOTS, readingOfTrack, Slots } from './slots';
import { standingHeight, type Surface } from './surfaces';
import {
  Tracks,
  type Compared,
  type Look,
  type Sighting,
  type TrackKind,
  type TrackState,
} from './tracks';
import type { Found, PlacedAt } from './types';

const PETS = new Set(['cat', 'dog']);
const HELD_AFTER_MS = 700;

export function trackKindOf(name: string, people = false): TrackKind | null {
  const known = name.trim().toLowerCase();
  if (PETS.has(known)) return 'pet';
  return people && known === 'person' ? 'person' : null;
}

export const checkedPlan = (plan: PlanTransform | null, checked: boolean): PlanTransform | null =>
  checked ? plan : null;

export interface TrackingReport {
  pictures: number;
  animals: number;
  byDepth: number;
  byFloor: number;
  raised: number;
  unplaced: number;
  noPosition: number;
  shown: number;
  lost: number;
  returned: number;
  mostAtOnce: number;
  people: number;
  crowded: number;
  doubted: number;
}

export interface Answered {
  at: PlacedAt | null;
  pet: number | null;
}

const round = (value: number) => Math.round(value * 100) / 100;

export class ObjectTracking {
  private readonly tracks = new Tracks();
  private readonly slots = new Slots();
  private readonly personSlots = new Slots(PERSON_SLOTS, 'person');
  private readonly states = new Map<number, TrackState>();
  private readonly everShown = new Set<number>();
  private readonly counts: TrackingReport = {
    pictures: 0,
    animals: 0,
    byDepth: 0,
    byFloor: 0,
    raised: 0,
    unplaced: 0,
    noPosition: 0,
    shown: 0,
    lost: 0,
    returned: 0,
    mostAtOnce: 0,
    people: 0,
    crowded: 0,
    doubted: 0,
  };

  constructor(
    private readonly people = false,
    private readonly surfaces: readonly Surface[] = [],
  ) {}

  private get pets() {
    return this.tracks.visible.filter(({ kind }) => kind === 'pet');
  }

  private place(found: Found, picture: PictureFrame | null, pet: boolean): PlacedAt | null {
    const count = (what: Exclude<keyof TrackingReport, 'doubted'>) => {
      if (pet) this.counts[what]++;
    };
    if (!picture) {
      count('noPosition');
      return null;
    }
    const placed = placeBox(found.box, picture, found.cut);
    if (!placed) {
      count('unplaced');
      return null;
    }
    count(placed.how === 'depth' ? 'byDepth' : 'byFloor');
    if (placed.raised) count('raised');
    return {
      x: round(placed.x),
      z: round(placed.z),
      how: placed.how,
      raised: placed.raised,
      ...(pet &&
        placed.raised && {
          heightM: round(standingHeight(this.surfaces, placed.x, placed.z, placed.heightM)),
        }),
    };
  }

  private note() {
    for (const { id, kind, state } of this.tracks.all) {
      const before = this.states.get(id);
      if (kind === 'person') {
        if (state === 'visible' && !this.everShown.has(id)) this.counts.people++;
        if (state === 'visible') this.everShown.add(id);
        this.states.set(id, state);
        continue;
      }
      if (state === 'visible' && before !== 'visible') {
        if (this.everShown.has(id)) this.counts.returned++;
        else this.counts.shown++;
        this.everShown.add(id);
      }
      if (state === 'lost' && before === 'visible') this.counts.lost++;
      this.states.set(id, state);
    }
    this.counts.mostAtOnce = Math.max(this.counts.mostAtOnce, this.pets.length);
  }

  answer(t: number, found: readonly Found[], picture: PictureFrame | null): Answered[] {
    this.counts.pictures++;
    const sightings: Sighting[] = [];
    const places = found.map((one) => {
      const kind = trackKindOf(one.name, this.people);
      if (kind === 'pet') this.counts.animals++;
      const at = kind ? this.place(one, picture, kind === 'pet') : null;
      if (!kind || !at) return { at, sighting: null };
      const sighting: Sighting = {
        kind,
        x: at.x,
        z: at.z,
        score: one.score,
        ...(at.heightM !== undefined && { heightM: at.heightM }),
      };
      sightings.push(sighting);
      return { at: kind === 'pet' ? at : null, sighting };
    });
    this.tracks.update(t, sightings);
    this.note();
    return places.map(({ at, sighting }) => {
      const track = sighting && this.tracks.of(sighting);
      if (track?.kind !== 'pet' || track.state !== 'visible') return { at, pet: null };
      if (!this.tracks.crowded(track)) return { at, pet: track.id };
      this.counts.crowded++;
      return { at, pet: null };
    });
  }

  keep(track: number, look: Look) {
    this.tracks.keep(track, look);
  }

  know(cats: readonly CatVectors[]) {
    this.tracks.know(cats);
  }

  get looks(): readonly (readonly Look[])[] {
    return this.tracks.looks;
  }

  get comparison(): Compared {
    return this.tracks.comparison;
  }

  get alone(): { looks: readonly Look[]; named: ActorId | null } | null {
    const [track, ...more] = this.pets;
    return track && more.length === 0
      ? { looks: track.looks, named: this.tracks.named(track) }
      : null;
  }

  get named(): ActorId[] {
    return this.pets.flatMap((track) => this.tracks.named(track) ?? []);
  }

  get visible(): number {
    return this.pets.length;
  }

  get peopleVisible(): number {
    return this.tracks.visible.length - this.pets.length;
  }

  readings(t: number, floor: Floor): (LiveReading | null)[] {
    this.tracks.age(t);
    this.note();
    return this.slots
      .assign(this.tracks.all)
      .map(
        (track) =>
          track &&
          readingOfTrack(
            track,
            floor,
            t - track.seenAt > HELD_AFTER_MS,
            this.tracks.named(track) ?? undefined,
          ),
      );
  }

  peopleReadings(t: number, floor: Floor): (LiveReading | null)[] {
    this.tracks.age(t);
    this.note();
    return this.personSlots
      .assign(this.tracks.all)
      .map((track) => track && readingOfTrack(track, floor, t - track.seenAt > HELD_AFTER_MS));
  }

  report(): TrackingReport {
    return { ...this.counts, doubted: this.tracks.doubted };
  }
}
