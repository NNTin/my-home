import type { ActorId } from '@my-home/shared';
import type { CatVectors } from '../objects/identity';
import { createScope } from '../../../scope/scope';
import { PetLooks } from '../objects/looks';
import { trackKindOf } from '../objects/tracking';
import { Tracks, type Look, type Sighting, type TrackState } from '../objects/tracks';
import type { Box, Found, PlacedAt, View } from '../objects/types';
import type { RecordingLine } from '../recording';

export interface Size {
  width: number;
  height: number;
}

export interface PlannedCrop {
  key: string;
  ms: number;
  track: number;
  crop: Box;
  box: Box;
}

export interface SeenFound extends Found {
  at?: PlacedAt;
  track: number | null;
}

export interface Answer {
  ms: number;
  view: View;
  found: SeenFound[];
}

export interface Snapshot {
  ms: number;
  track: number;
  state: TrackState;
  x: number;
  z: number;
  name: ActorId | null;
  returned: boolean;
}

export interface Simulated {
  crops: PlannedCrop[];
  answers: Answer[];
  snapshots: Snapshot[];
}

export interface Known {
  looks: ReadonlyMap<string, Look>;
  cats: readonly CatVectors[];
}

type ObjectsLine = Extract<RecordingLine, { kind: 'objects' }>;

const keyOf = (answer: number, track: number) => `${answer}:${track}`;

export const startOf = (lines: readonly RecordingLine[]): number =>
  lines.find(({ kind }) => kind === 'video-start')?.t ??
  lines.find(({ kind }) => kind === 'frame')?.t ??
  lines[0]?.t ??
  0;

export async function simulate(
  lines: readonly RecordingLine[],
  size: Size,
  known: Known | null = null,
): Promise<Simulated> {
  const start = startOf(lines);
  const tracks = new Tracks();
  if (known) tracks.know(known.cats);
  let now = 0;
  let answer = -1;
  let cut: Box | null = null;
  let asked: Box = [0, 0, 1, 1];
  const crops: PlannedCrop[] = [];
  const sharing = { homeId: 'home', signal: createScope().signal };
  const looks = new PetLooks({
    now: () => now,
    inference: () => 'on',
    cut: (_, crop) => {
      cut = [
        crop.left / size.width,
        crop.top / size.height,
        crop.width / size.width,
        crop.height / size.height,
      ];
    },
    ask: (_, request) => {
      asked = request.box;
      return Promise.resolve({
        mask: { model: 'none', width: 1, height: 1, png: '', coverage: 0, confidence: 0 },
        vector: { model: 'none', values: [] },
      });
    },
    keep: (track) => {
      const key = keyOf(answer, track);
      const crop = cut;
      cut = null;
      if (crop) crops.push({ key, ms: now - start, track, crop, box: asked });
      const seen = known?.looks.get(key);
      if (seen) tracks.keep(track, seen);
    },
  });
  const answers: Answer[] = [];
  const snapshots: Snapshot[] = [];
  const states = new Map<number, TrackState>();
  const objects = lines.filter((line): line is ObjectsLine => line.kind === 'objects');
  for (const [index, line] of objects.entries()) {
    answer = index;
    now = line.t - line.ageMs;
    const sightings = line.found.map(({ name, score, at }): Sighting | null => {
      const kind = trackKindOf(name);
      return kind && at ? { kind, x: at.x, z: at.z, score } : null;
    });
    tracks.update(
      now,
      sightings.filter((one): one is Sighting => one !== null),
    );
    const found = line.found.map((one, at): SeenFound => {
      const sighting = sightings[at];
      const track = sighting ? tracks.of(sighting) : null;
      return { ...one, track: track?.id ?? null };
    });
    const pets = found.map(({ track }) => {
      const made = tracks.all.find(({ id }) => id === track);
      return made?.state === 'visible' && !tracks.crowded(made) ? made.id : null;
    });
    const view = line.view ?? 'whole';
    looks.see(sharing, { id: index, view, ...size, found: line.found, pets });
    if (cut) await looks.cutOut({ id: index, ms: 0, jpeg: '' });
    answers.push({ ms: now - start, view, found });
    for (const track of tracks.all) {
      if (track.kind !== 'pet') continue;
      const before = states.get(track.id);
      states.set(track.id, track.state);
      if (track.state !== 'visible') continue;
      snapshots.push({
        ms: now - start,
        track: track.id,
        state: track.state,
        x: track.x,
        z: track.z,
        name: tracks.named(track),
        returned: before === 'lost',
      });
    }
  }
  return { crops, answers, snapshots };
}
