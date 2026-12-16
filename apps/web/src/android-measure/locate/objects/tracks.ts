import type { ActorId } from '@my-home/shared';
import { alikeTo, claimOf, LOOKS_LEAST, type CatVectors, type Claim } from './identity';

export type TrackKind = 'pet' | 'person';
export type TrackState = 'tentative' | 'visible' | 'lost';

export interface Sighting {
  kind: TrackKind;
  x: number;
  z: number;
  score: number;
  heightM?: number;
}

export interface Look {
  model: string;
  values: readonly number[];
  coverage: number;
  confidence: number;
}

export interface Track {
  id: number;
  kind: TrackKind;
  state: TrackState;
  x: number;
  z: number;
  heightM: number;
  vx: number;
  vz: number;
  score: number;
  hits: number;
  firstAt: number;
  seenAt: number;
  looks: Look[];
  earlier: Look[][];
  claim: Claim | null;
}

export interface Compared {
  looks: number;
  named: number;
  alike: Map<ActorId | null, number[]>;
}

export const OPEN_SCORE = 0.5;
const CONFIRM_HITS = 3;
const TENTATIVE_MS = 1_500;
const LOSE_MS = 2_500;
const FORGET_MS = 10 * 60_000;
const GATE_M = 0.6;
const SPEED_M_PER_S = 2.5;
const RETURN_M = 1.5;
const RETURN_M_PER_S = 1;
const RETURN_MOST_M = 6;
const SMOOTH = 0.5;
const LOOKS_KEPT = 20;
const CROWDED_M = 0.8;

interface Pair {
  sighting: Sighting;
  track: Track;
  distance: number;
}

const apart = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

export class Tracks {
  private readonly tracks: Track[] = [];
  private readonly matched = new WeakMap<Sighting, Track>();
  private cats: readonly CatVectors[] = [];
  private readonly compared: Compared = { named: 0, looks: 0, alike: new Map() };
  private nextId = 1;
  private doubtedReturns = 0;

  get all(): readonly Track[] {
    return this.tracks;
  }

  get visible(): readonly Track[] {
    return this.tracks.filter(({ state }) => state === 'visible');
  }

  of(sighting: Sighting): Track | null {
    return this.matched.get(sighting) ?? null;
  }

  get looks(): readonly (readonly Look[])[] {
    return this.tracks.flatMap(({ earlier, looks }) =>
      [...earlier, looks].filter(({ length }) => length > 0),
    );
  }

  know(cats: readonly CatVectors[]) {
    this.cats = cats;
    for (const track of this.tracks) this.recognise(track);
  }

  keep(id: number, look: Look) {
    const track = this.tracks.find((one) => one.id === id);
    if (track?.kind !== 'pet') return;
    track.looks.push(look);
    if (track.looks.length > LOOKS_KEPT) track.looks.shift();
    this.recognise(track);
    this.compared.looks++;
    if (track.claim) this.compared.named++;
    for (const { actorId, vectors } of this.cats) {
      const value = alikeTo(look, vectors);
      if (value === null) continue;
      const values = this.compared.alike.get(actorId) ?? [];
      this.compared.alike.set(actorId, [...values, value]);
    }
  }

  get comparison(): Compared {
    return this.compared;
  }

  private recognise(track: Track) {
    if (track.looks.length < LOOKS_LEAST) return;
    track.claim = claimOf(track.looks, this.cats, track.claim?.actorId ?? null);
  }

  named(track: Track): ActorId | null {
    const { claim } = track;
    if (!claim) return null;
    const stronger = this.tracks.some(
      (other) =>
        other !== track &&
        other.state === 'visible' &&
        other.claim?.actorId === claim.actorId &&
        (other.claim.alike > claim.alike ||
          (other.claim.alike === claim.alike && other.id < track.id)),
    );
    return stronger ? null : claim.actorId;
  }

  private predicted(track: Track, t: number) {
    const seconds = Math.min((t - track.seenAt) / 1000, 1);
    return { x: track.x + track.vx * seconds, z: track.z + track.vz * seconds };
  }

  private reach(track: Track, t: number): number {
    const seconds = (t - track.seenAt) / 1000;
    if (track.state !== 'lost') return GATE_M + Math.min(seconds, 1) * SPEED_M_PER_S;
    return Math.min(RETURN_M + seconds * RETURN_M_PER_S, RETURN_MOST_M);
  }

  private pairs(sightings: readonly Sighting[], t: number, lost: boolean): Pair[] {
    const pairs: Pair[] = [];
    for (const sighting of sightings)
      for (const track of this.tracks) {
        if (track.kind !== sighting.kind || (track.state === 'lost') !== lost) continue;
        const distance = apart(lost ? track : this.predicted(track, t), sighting);
        if (distance <= this.reach(track, t)) pairs.push({ sighting, track, distance });
      }
    return pairs.sort((a, b) => a.distance - b.distance);
  }

  private match(sightings: readonly Sighting[], t: number, taken: Set<Track>, lost: boolean) {
    const matched = new Set<Sighting>();
    const pairs = this.pairs(sightings, t, lost);
    for (const { sighting, track } of pairs) {
      if (taken.has(track) || matched.has(sighting)) continue;
      const doubtful =
        lost &&
        pairs.some(
          (pair) =>
            (pair.sighting === sighting && pair.track !== track && !taken.has(pair.track)) ||
            (pair.track === track && pair.sighting !== sighting && !matched.has(pair.sighting)),
        );
      taken.add(track);
      matched.add(sighting);
      this.continue(track, sighting, t);
      if (!doubtful) continue;
      track.claim = null;
      this.doubtedReturns++;
    }
    return sightings.filter((sighting) => !matched.has(sighting));
  }

  crowded(track: Track): boolean {
    return this.tracks.some(
      (other) =>
        other !== track &&
        other.kind === track.kind &&
        other.state !== 'lost' &&
        apart(other, track) < CROWDED_M,
    );
  }

  get doubted(): number {
    return this.doubtedReturns;
  }

  private continue(track: Track, sighting: Sighting, t: number) {
    this.matched.set(sighting, track);
    const seconds = (t - track.seenAt) / 1000;
    const x = track.x + SMOOTH * (sighting.x - track.x);
    const z = track.z + SMOOTH * (sighting.z - track.z);
    const returned = track.state === 'lost';
    if (returned || seconds <= 0) Object.assign(track, { vx: 0, vz: 0 });
    else Object.assign(track, { vx: (x - track.x) / seconds, vz: (z - track.z) / seconds });
    Object.assign(track, returned ? { x: sighting.x, z: sighting.z } : { x, z });
    track.heightM = sighting.heightM ?? 0;
    track.score += SMOOTH * (sighting.score - track.score);
    track.hits++;
    track.seenAt = t;
    if (returned) {
      track.state = 'visible';
      track.earlier.push(track.looks);
      track.looks = [];
    }
    if (track.state === 'tentative' && track.hits >= CONFIRM_HITS) track.state = 'visible';
  }

  age(t: number) {
    for (let index = this.tracks.length - 1; index >= 0; index--) {
      const track = this.tracks[index];
      if (!track) continue;
      const unseen = t - track.seenAt;
      if (track.state === 'tentative' && unseen > TENTATIVE_MS) this.tracks.splice(index, 1);
      else if (track.state === 'visible' && unseen > LOSE_MS) track.state = 'lost';
      else if (track.state === 'lost' && unseen > FORGET_MS) this.tracks.splice(index, 1);
    }
  }

  update(t: number, sightings: readonly Sighting[]): readonly Track[] {
    this.age(t);
    const taken = new Set<Track>();
    const open = this.match(sightings, t, taken, false).filter(({ score }) => score >= OPEN_SCORE);
    for (const sighting of this.match(open, t, taken, true)) {
      const { kind, x, z, score } = sighting;
      const made: Track = {
        id: this.nextId++,
        kind,
        state: 'tentative',
        x,
        z,
        heightM: sighting.heightM ?? 0,
        vx: 0,
        vz: 0,
        score,
        hits: 1,
        firstAt: t,
        seenAt: t,
        looks: [],
        earlier: [],
        claim: null,
      };
      this.matched.set(sighting, made);
      this.tracks.push(made);
      taken.add(made);
    }
    return this.tracks;
  }
}
