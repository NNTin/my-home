import type { RecordingLine } from '../recording';
import { trackKindOf } from './tracking';
import { Tracks, type Sighting, type TrackKind, type TrackState } from './tracks';

export interface TrackSummary {
  id: number;
  kind: TrackKind;
  fromS: number;
  toS: number;
  pictures: number;
  shownAfterS: number | null;
  lost: number;
  returned: number;
  pathM: number;
}

export interface ObjectsReplay {
  answers: number;
  animals: number;
  byDepth: number;
  byFloor: number;
  raised: number;
  unplaced: number;
  mostAtOnce: number;
  tracks: TrackSummary[];
}

interface Last {
  state: TrackState | null;
  at: { x: number; z: number } | null;
}

export function replayObjects(lines: readonly RecordingLine[]): ObjectsReplay {
  const tracks = new Tracks();
  const followed = new Map<number, TrackSummary>();
  const lasts = new Map<number, Last>();
  const replay: ObjectsReplay = {
    answers: 0,
    animals: 0,
    byDepth: 0,
    byFloor: 0,
    raised: 0,
    unplaced: 0,
    mostAtOnce: 0,
    tracks: [],
  };
  const first = lines.find(({ kind }) => kind === 'frame')?.t ?? lines[0]?.t ?? 0;
  for (const line of lines) {
    if (line.kind !== 'objects') continue;
    replay.answers++;
    const t = line.t - line.ageMs;
    const seconds = (t - first) / 1000;
    const sightings: Sighting[] = [];
    for (const { name, score, at } of line.found) {
      const kind = trackKindOf(name);
      if (!kind) continue;
      replay.animals++;
      if (!at) {
        replay.unplaced++;
        continue;
      }
      replay[at.how === 'depth' ? 'byDepth' : 'byFloor']++;
      if (at.raised) replay.raised++;
      sightings.push({ kind, x: at.x, z: at.z, score });
    }
    for (const track of tracks.update(t, sightings)) {
      const row: TrackSummary = followed.get(track.id) ?? {
        id: track.id,
        kind: track.kind,
        fromS: seconds,
        toS: seconds,
        pictures: 0,
        shownAfterS: null,
        lost: 0,
        returned: 0,
        pathM: 0,
      };
      const last: Last = lasts.get(track.id) ?? { state: null, at: null };
      if (track.seenAt === t) {
        row.pictures++;
        row.toS = seconds;
        if (last.at) row.pathM += Math.hypot(track.x - last.at.x, track.z - last.at.z);
        last.at = { x: track.x, z: track.z };
      }
      if (track.state === 'visible' && last.state !== 'visible') {
        if (row.shownAfterS === null) row.shownAfterS = seconds - row.fromS;
        else row.returned++;
      }
      if (track.state === 'lost' && last.state === 'visible') row.lost++;
      last.state = track.state;
      followed.set(track.id, row);
      lasts.set(track.id, last);
    }
    replay.mostAtOnce = Math.max(replay.mostAtOnce, tracks.visible.length);
  }
  replay.tracks = [...followed.values()];
  return replay;
}

const seconds = (value: number) => `${value.toFixed(1)} s`;

export function objectsMarkdown(replay: ObjectsReplay): string {
  const placed = replay.byDepth + replay.byFloor;
  const head = [
    '### Tracks of the recording',
    '',
    `- ${replay.answers} detector answers with ${replay.animals} boxes of animals: ${placed} placed (${replay.byDepth} by depth, ${replay.raised} of them off the floor; ${replay.byFloor} by the floor under the box), ${replay.unplaced} without a place`,
  ];
  if (replay.answers === 0)
    return [
      ...head,
      '- this recording holds no detector answers: record with "Detect objects" on',
    ].join('\n');
  if (replay.animals > 0 && placed === 0)
    return [
      ...head,
      '- no box has a place: the recording was made before the tracker, or Locate had no checked position',
    ].join('\n');
  const shown = replay.tracks.filter(({ shownAfterS }) => shownAfterS !== null);
  return [
    ...head,
    `- ${shown.length} tracks shown, ${replay.mostAtOnce} at once at most; ${replay.tracks.length - shown.length} seen too briefly to be shown`,
    '',
    '| Track | Kind | First seen | Last seen | Pictures | Shown after | Lost | Came back | Path |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...replay.tracks.map(
      (track) =>
        `| ${track.id} | ${track.kind} | ${seconds(track.fromS)} | ${seconds(track.toS)} | ${track.pictures} | ${track.shownAfterS === null ? 'never' : seconds(track.shownAfterS)} | ${track.lost} | ${track.returned} | ${track.pathM.toFixed(1)} m |`,
    ),
  ].join('\n');
}
