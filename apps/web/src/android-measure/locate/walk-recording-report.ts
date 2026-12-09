import { median, p95 } from '../hands/stats';
import type { Recording, RecordingLine } from './recording';

const seconds = (ms: number) => (ms / 1000).toFixed(3);
const milliseconds = (ms: number | null) => ms?.toFixed(1) ?? '–';

function timing(values: number[]) {
  const middle = median(values);
  return middle === null
    ? '–'
    : `${milliseconds(middle)} ms median, ${milliseconds(p95(values))} ms p95`;
}

function corrections(searches: Extract<RecordingLine, { kind: 'walk-search' }>[]) {
  if (!searches.some((search) => search.adjustment || search.verification)) return [];
  return [
    '',
    '| Search finished (s) | Verification | Update | Translation (m) | Heading (°) | Blend (ms) |',
    '| --- | --- | --- | --- | --- | --- |',
    ...searches
      .filter((search) => search.adjustment || search.verification)
      .map(
        ({ t, adjustment, verification }) =>
          `| ${seconds(t)} | ${verification ?? '–'} | ${adjustment?.kind ?? '–'} | ${adjustment?.distanceM.toFixed(3) ?? '–'} | ${adjustment?.turnDeg.toFixed(1) ?? '–'} | ${milliseconds(adjustment?.durationMs ?? null)} |`,
      ),
  ];
}

function depthCoverage(lines: readonly RecordingLine[]) {
  const depth = lines.filter((line) => line.kind === 'depth');
  const missing = lines.filter((line) => line.kind === 'depth-missing');
  let longest = { from: 0, to: 0 };
  depth.slice(1).forEach(({ t }, i) => {
    const from = depth[i]?.t ?? t;
    if (t - from > longest.to - longest.from) longest = { from, to: t };
  });
  const reasons = new Map<string, number>();
  for (const { reason } of missing) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  const why = [...reasons].map(([reason, n]) => `${reason} ×${n}`).join(', ');
  return [
    `- Depth frames ${depth.length}; longest gap ${seconds(longest.to - longest.from)} s (from ${seconds(longest.from)} s)`,
    ...(missing.length ? [`- Depth asked for but missing ${missing.length} times: ${why}`] : []),
  ];
}

export function walkRecordingMarkdown({ header, lines }: Recording) {
  const poses = lines.filter((line) => line.kind === 'walk-pose');
  const searches = lines.filter((line) => line.kind === 'walk-search');
  const marks = lines.filter((line) => line.kind === 'walk-mark');
  if (!poses.length && !searches.length && !marks.length) return '';

  const frames = lines.filter((line) => line.kind === 'frame');
  const gaps = frames.slice(1).map(({ t }, index) => t - (frames[index]?.t ?? t));
  const first = poses.find(({ position }) => position);
  const checked = poses.find(({ status, position }) => position && status !== 'start');
  const motion = lines.find(({ kind }) => kind === 'walk-motion');
  const changes = poses.filter(
    ({ status, position }, i) =>
      status !== poses[i - 1]?.status ||
      position?.room !== poses[i - 1]?.position?.room ||
      position?.roomReason !== poses[i - 1]?.position?.roomReason,
  );
  return [
    '## Live Android recording',
    '',
    `Viewer commit ${header.commit ?? 'unavailable'}. Model SHA-256 ${header.modelSha256 ?? 'unavailable'}.`,
    first
      ? `First live position at ${seconds(first.t)} s, ${first.position?.room ?? 'room uncertain'}.`
      : 'No live position was published.',
    ...(checked && motion
      ? [`- Recorded motion to first fix ${seconds(checked.t - motion.t)} s`]
      : []),
    `- Recorded XR frame interval ${timing(gaps)}`,
    `- Worker compute time ${timing(searches.map(({ workerMs }) => workerMs))}`,
    `- Search round-trip time ${timing(searches.map(({ t, from }) => t - from))}`,
    ...depthCoverage(lines),
    '',
    '| Time (s) | Live state | Room | Reason |',
    '| --- | --- | --- | --- |',
    ...changes.map(
      ({ t, status, position }) =>
        `| ${seconds(t)} | ${status} | ${position?.room ?? '–'} | ${position?.roomReason ?? '–'} |`,
    ),
    '',
    '| Finished (s) | Depth captured (s) | Search | Views | Worker (ms) | Round trip (ms) | Score | Position margin | State |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...searches.map(
      ({ t, captured, from, global, views, workerMs, status, best, margin }) =>
        `| ${seconds(t)} | ${seconds(captured)} | ${global ? 'floor' : 'nearby'} | ${views} | ${milliseconds(workerMs)} | ${t - from} | ${best?.score.toFixed(3) ?? '–'} | ${margin?.toFixed(3) ?? '–'} | ${status} |`,
    ),
    ...corrections(searches),
    '',
    '| Phone marker | Tap (s) | Pose age (ms) | Estimated X (m) | Estimated Z (m) | Room |',
    '| --- | --- | --- | --- | --- | --- |',
    ...marks.map(
      ({ n, t, poseAt, position }) =>
        `| ${n} | ${seconds(t)} | ${t - poseAt} | ${position?.x.toFixed(3) ?? '–'} | ${position?.z.toFixed(3) ?? '–'} | ${position?.room ?? '–'} |`,
    ),
  ].join('\n');
}
