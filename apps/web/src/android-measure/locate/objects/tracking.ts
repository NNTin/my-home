import type { LiveReading } from '../../../live-feed/publish';
import type { PlanTransform } from '../frame';
import type { Floor } from '../live-pose';
import { placeBox, type PictureFrame } from './position';
import { readingOfTrack, Slots } from './slots';
import { Tracks, type Sighting, type TrackKind, type TrackState } from './tracks';
import type { Found, PlacedAt } from './types';

const PETS = new Set(['cat', 'dog']);
const HELD_AFTER_MS = 700;

export const trackKindOf = (name: string): TrackKind | null =>
  PETS.has(name.trim().toLowerCase()) ? 'pet' : null;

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
}

const round = (value: number) => Math.round(value * 100) / 100;

export class ObjectTracking {
  private readonly tracks = new Tracks();
  private readonly slots = new Slots();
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
  };

  private place(found: Found, picture: PictureFrame | null): PlacedAt | null {
    this.counts.animals++;
    if (!picture) {
      this.counts.noPosition++;
      return null;
    }
    const placed = placeBox(found.box, picture, found.cut);
    if (!placed) {
      this.counts.unplaced++;
      return null;
    }
    this.counts[placed.how === 'depth' ? 'byDepth' : 'byFloor']++;
    if (placed.raised) this.counts.raised++;
    return { x: round(placed.x), z: round(placed.z), how: placed.how, raised: placed.raised };
  }

  private note() {
    for (const { id, state } of this.tracks.all) {
      const before = this.states.get(id);
      if (state === 'visible' && before !== 'visible') {
        if (this.everShown.has(id)) this.counts.returned++;
        else this.counts.shown++;
        this.everShown.add(id);
      }
      if (state === 'lost' && before === 'visible') this.counts.lost++;
      this.states.set(id, state);
    }
    this.counts.mostAtOnce = Math.max(this.counts.mostAtOnce, this.tracks.visible.length);
  }

  answer(t: number, found: readonly Found[], picture: PictureFrame | null): (PlacedAt | null)[] {
    this.counts.pictures++;
    const sightings: Sighting[] = [];
    const places = found.map((one) => {
      const kind = trackKindOf(one.name);
      const at = kind ? this.place(one, picture) : null;
      if (kind && at) sightings.push({ kind, x: at.x, z: at.z, score: one.score });
      return at;
    });
    this.tracks.update(t, sightings);
    this.note();
    return places;
  }

  get visible(): number {
    return this.tracks.visible.length;
  }

  readings(t: number, floor: Floor): (LiveReading | null)[] {
    this.tracks.age(t);
    this.note();
    return this.slots
      .assign(this.tracks.all)
      .map((track) => track && readingOfTrack(track, floor, t - track.seenAt > HELD_AFTER_MS));
  }

  report(): TrackingReport {
    return { ...this.counts };
  }
}
