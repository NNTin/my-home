import type { ActorId } from '@my-home/shared';
import type { LiveReading } from '../../../live-feed/publish';
import type { Floor } from '../live-pose';
import type { Track, TrackKind } from './tracks';

export const PET_SLOTS = 4;
export const PERSON_SLOTS = 4;

const round = (value: number) => Math.round(value * 100) / 100;

export function readingOfTrack(
  { x, z, heightM, score }: Track,
  floor: Floor,
  held = false,
  actorId?: ActorId,
): LiveReading {
  return {
    pose: {
      position: { x: round(x), y: round(floor.y + heightM), z: round(z) },
      ...(floor.levelId !== undefined && { levelId: floor.levelId }),
    },
    quality: {
      state: held ? 'limited' : 'tracking',
      confidence: round(Math.min(1, Math.max(0, score))),
    },
    ...(actorId !== undefined && { actorId }),
  };
}

export class Slots {
  private readonly held = new Map<number, number>();

  constructor(
    private readonly count = PET_SLOTS,
    private readonly kind: TrackKind = 'pet',
  ) {}

  private free(tracks: readonly Track[]): number | null {
    const used = new Set(this.held.values());
    for (let slot = 0; slot < this.count; slot++) if (!used.has(slot)) return slot;
    const waiting = tracks
      .filter((track) => track.state === 'lost' && this.held.has(track.id))
      .sort((a, b) => a.seenAt - b.seenAt)[0];
    const slot = waiting && this.held.get(waiting.id);
    if (waiting === undefined || slot === undefined) return null;
    this.held.delete(waiting.id);
    return slot;
  }

  assign(tracks: readonly Track[]): (Track | null)[] {
    const pets = tracks.filter(({ kind }) => kind === this.kind);
    const known = new Set(pets.map(({ id }) => id));
    for (const id of this.held.keys()) if (!known.has(id)) this.held.delete(id);
    const visible = pets
      .filter(({ state }) => state === 'visible')
      .sort((a, b) => a.firstAt - b.firstAt);
    for (const track of visible) {
      if (this.held.has(track.id)) continue;
      const slot = this.free(pets);
      if (slot !== null) this.held.set(track.id, slot);
    }
    const shown: (Track | null)[] = Array.from({ length: this.count }, () => null);
    for (const track of visible) {
      const slot = this.held.get(track.id);
      if (slot !== undefined) shown[slot] = track;
    }
    return shown;
  }
}
