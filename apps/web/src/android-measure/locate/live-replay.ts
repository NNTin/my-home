import { nextWrite, type LiveReading, type WriteKind } from '../../live-feed/publish';
import { LivePoseSource, type Tracked } from './live-pose';
import type { LocateMap } from './map';
import type { Recording } from './recording';
import { replayTrajectory } from './trajectory-replay';

const TICK_MS = 100;
const KEEPALIVE_MS = 1000;

export interface LiveRow {
  t: number;
  kind: WriteKind;
  reading: LiveReading | undefined;
  stepM: number | null;
}

export function replayLive(recording: Recording, map: LocateMap): LiveRow[] {
  const { figure } = recording.header.start;
  const source = new LivePoseSource(figure);
  const rows: LiveRow[] = [];
  let tracked: Tracked = { position: null, checked: false, steady: true, score: null };
  let shown: LiveReading | undefined;
  let last: LiveReading | undefined;
  let sentAt = -Infinity;
  let due = 0;
  replayTrajectory(recording, map, {
    search: (_work, fits) => {
      tracked = { ...tracked, score: fits[0]?.score ?? tracked.score };
    },
    frame: (raw, position, checked) => {
      tracked = { ...tracked, position, checked };
      if (raw.t < due) return;
      due = raw.t + TICK_MS;
      const write = nextWrite(
        'you',
        shown,
        source.read(raw.t, tracked),
        raw.t - sentAt,
        KEEPALIVE_MS,
      );
      if (!write) return;
      const to = write.kind === 'pose' ? write.shown?.pose.position : undefined;
      const from = last?.pose.position;
      rows.push({
        t: raw.t,
        kind: write.kind,
        reading: write.kind === 'pose' ? write.shown : undefined,
        stepM: to && from ? Math.hypot(to.x - from.x, to.z - from.z) : null,
      });
      shown = write.shown;
      last = write.kind === 'pose' ? write.shown : write.kind === 'hide' ? undefined : last;
      sentAt = raw.t;
    },
  });
  return rows;
}

const seconds = (t: number) => (t / 1000).toFixed(1);

export function liveMarkdown(rows: readonly LiveRow[]): string {
  const poses = rows.filter(({ kind }) => kind === 'pose');
  const count = (kind: WriteKind) => rows.filter((row) => row.kind === kind).length;
  const busiest = poses.reduce(
    (most, row, i) => Math.max(most, poses.filter(({ t }, j) => j >= i && t < row.t + 1000).length),
    0,
  );
  const jump = poses.reduce<LiveRow | null>(
    (worst, row) => ((row.stepM ?? 0) > (worst?.stepM ?? 0) ? row : worst),
    null,
  );
  const limited = poses.filter(({ reading }) => reading?.quality?.state === 'limited').length;
  const [first] = poses;
  return [
    '## Live pose stream',
    '',
    first
      ? `First pose at ${seconds(first.t)} s. ${poses.length} poses (${limited} limited), ${count('keepalive')} keepalives, taken off the feed ${count('hide')} times.`
      : 'No pose would be published: the walk never has a depth-checked position.',
    ...(first
      ? [
          `At most ${busiest} poses in one second. Largest step between two poses ${(jump?.stepM ?? 0).toFixed(2)} m${jump ? ` at ${seconds(jump.t)} s` : ''}.`,
        ]
      : []),
    '',
    '| Time (s) | Write | X (m) | Z (m) | Heading (°) | Quality | Step (m) |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows
      .filter(({ kind }) => kind !== 'keepalive')
      .map(({ t, kind, reading, stepM }) => {
        const pose = reading?.pose;
        const yaw = pose?.yaw === undefined ? '–' : ((pose.yaw * 180) / Math.PI).toFixed(0);
        const quality = reading?.quality
          ? `${reading.quality.state}${reading.quality.confidence === undefined ? '' : ` ${reading.quality.confidence.toFixed(2)}`}`
          : '–';
        return `| ${seconds(t)} | ${kind} | ${pose?.position.x.toFixed(2) ?? '–'} | ${pose?.position.z.toFixed(2) ?? '–'} | ${yaw} | ${quality} | ${stepM?.toFixed(2) ?? '–'} |`;
      }),
  ].join('\n');
}
