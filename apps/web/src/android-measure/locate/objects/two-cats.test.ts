// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { trackKindOf } from './tracking';
import { Tracks, type Sighting } from './tracks';
import type { PlacedAt } from './types';

interface Answer {
  t: number;
  ageMs: number;
  found: { name: string; score: number; at?: PlacedAt }[];
}

const answers: Answer[] = readFileSync(new URL('./two-cats.ndjson', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as Answer);

interface Taken {
  seconds: number;
  track: number;
  crowded: boolean;
}

function replay() {
  const tracks = new Tracks();
  const taken: Taken[] = [];
  const ids = new Set<number>();
  for (const { t, ageMs, found } of answers) {
    const at = t - ageMs;
    const sightings: Sighting[] = found.flatMap(({ name, score, at: place }) => {
      const kind = trackKindOf(name);
      return kind && place ? [{ kind, x: place.x, z: place.z, score }] : [];
    });
    const before = new Map(tracks.all.map((track) => [track.id, { x: track.x, z: track.z }]));
    tracks.update(at, sightings);
    for (const sighting of sightings) {
      const track = tracks.of(sighting);
      if (!track) continue;
      ids.add(track.id);
      const was = before.get(track.id);
      if (!was) continue;
      const mine = Math.hypot(sighting.x - was.x, sighting.z - was.z);
      const nearer = sightings.some(
        (other) => other !== sighting && Math.hypot(other.x - was.x, other.z - was.z) < mine,
      );
      if (nearer)
        taken.push({ seconds: at / 1000, track: track.id, crowded: tracks.crowded(track) });
    }
  }
  return { taken, ids, doubted: tracks.doubted };
}

describe('two cats of a recording, replayed from its detector answers', () => {
  it('never gives one cat the track of the other while they are apart', () => {
    const { taken } = replay();
    expect(taken.filter(({ seconds }) => seconds < 80)).toEqual([]);
    expect(taken.filter(({ crowded }) => !crowded)).toEqual([]);
  });

  it('takes no look while the two wrestle, and doubts the returns another cat could have made', () => {
    const { taken, doubted } = replay();
    expect(taken.length).toBeLessThanOrEqual(2);
    for (const { seconds } of taken) expect(seconds).toBeGreaterThan(290);
    expect(doubted).toBeGreaterThan(0);
  });
});
