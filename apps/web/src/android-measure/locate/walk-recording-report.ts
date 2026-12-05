import { median, p95 } from '../hands/stats';
import type { Recording } from './recording';

const seconds = (ms: number) => (ms / 1000).toFixed(3);
const milliseconds = (ms: number | null) => ms?.toFixed(1) ?? '–';

function timing(values: number[]) {
  const middle = median(values);
  return middle === null
    ? '–'
    : `${milliseconds(middle)} ms median, ${milliseconds(p95(values))} ms p95`;
}

export function walkRecordingMarkdown({ header, lines }: Recording) {
  const poses = lines.filter((line) => line.kind === 'walk-pose');
  const searches = lines.filter((line) => line.kind === 'walk-search');
  const marks = lines.filter((line) => line.kind === 'walk-mark');
  if (!poses.length && !searches.length && !marks.length) return '';

  const frames = lines.filter((line) => line.kind === 'frame');
  const gaps = frames.slice(1).map(({ t }, index) => t - (frames[index]?.t ?? t));
  const first = poses.find(({ position }) => position);
  const changes = poses.filter(
    ({ status, position }, i) =>
      status !== poses[i - 1]?.status || position?.room !== poses[i - 1]?.position?.room,
  );
  return [
    '## Live Android recording',
    '',
    `Viewer commit ${header.commit ?? 'unavailable'}. Model SHA-256 ${header.modelSha256 ?? 'unavailable'}.`,
    first
      ? `First live position at ${seconds(first.t)} s, ${first.position?.room ?? 'room uncertain'}.`
      : 'No live position was published.',
    `- Recorded XR frame interval ${timing(gaps)}`,
    `- Worker compute time ${timing(searches.map(({ workerMs }) => workerMs))}`,
    `- Search round-trip time ${timing(searches.map(({ t, from }) => t - from))}`,
    '',
    '| Time (s) | Live state | Room |',
    '| --- | --- | --- |',
    ...changes.map(
      ({ t, status, position }) => `| ${seconds(t)} | ${status} | ${position?.room ?? '–'} |`,
    ),
    '',
    '| Finished (s) | Depth captured (s) | Search | Views | Worker (ms) | Round trip (ms) | Score | Position margin | State |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...searches.map(
      ({ t, captured, from, global, views, workerMs, status, best, margin }) =>
        `| ${seconds(t)} | ${seconds(captured)} | ${global ? 'floor' : 'nearby'} | ${views} | ${milliseconds(workerMs)} | ${t - from} | ${best?.score.toFixed(3) ?? '–'} | ${margin?.toFixed(3) ?? '–'} | ${status} |`,
    ),
    '',
    '| Phone marker | Tap (s) | Pose age (ms) | Estimated X (m) | Estimated Z (m) | Room |',
    '| --- | --- | --- | --- | --- | --- |',
    ...marks.map(
      ({ n, t, poseAt, position }) =>
        `| ${n} | ${seconds(t)} | ${t - poseAt} | ${position?.x.toFixed(3) ?? '–'} | ${position?.z.toFixed(3) ?? '–'} | ${position?.room ?? '–'} |`,
    ),
  ].join('\n');
}
