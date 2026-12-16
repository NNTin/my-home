import type { DoorSwing } from '@my-home/shared';
import { median, p95 } from '../../hands/stats';
import { depthSamplerOf, type RecordingLine } from '../recording';
import { fitDoors, type DoorFit } from './fit';
import { raysOf } from './rays';
import { DoorWatch, type DoorSend } from './watch';

export interface DoorsReplay {
  doors: number;
  checks: number;
  fits: (DoorFit & { t: number })[];
  sends: (DoorSend & { t: number })[];
  took: number[];
}

export function replayDoors(
  lines: readonly RecordingLine[],
  swings: readonly DoorSwing[],
): DoorsReplay {
  const watch = new DoorWatch();
  const replay: DoorsReplay = { doors: swings.length, checks: 0, fits: [], sends: [], took: [] };
  let located = false;
  for (const line of lines) {
    if (line.kind === 'frame') located = line.phase === 'located';
    if (line.kind !== 'depth' || !located || line.use === 'fix') continue;
    const from = performance.now();
    const fits = fitDoors(
      swings,
      raysOf({
        projection: line.projection,
        transform: line.view,
        floorY: line.floorX,
        plan: line.plan,
        depth: depthSamplerOf(line),
      }),
    );
    replay.took.push(performance.now() - from);
    replay.checks++;
    for (const fit of fits) {
      replay.fits.push({ ...fit, t: line.t });
      const door = watch.see(fit, line.t);
      if (door) replay.sends.push({ ...door, t: line.t });
    }
  }
  return replay;
}

const seconds = (t: number) => `${(t / 1000).toFixed(1)} s`;
const ms = (value: number | null) => (value === null ? '–' : `${value.toFixed(1)} ms`);

export function doorsMarkdown(replay: DoorsReplay): string {
  const lines = [
    '# Doors',
    '',
    `${replay.doors} doors on the start's level; ${replay.checks} depth frames checked while located, ${ms(median(replay.took))} median and ${ms(p95(replay.took))} p95 per check on this machine.`,
    '',
  ];
  const ids = [...new Set(replay.fits.map(({ openingId }) => openingId))];
  if (ids.length === 0) return [...lines, 'No door was in view.'].join('\n');
  for (const id of ids) {
    const fits = replay.fits.filter(({ openingId }) => openingId === id);
    const sends = replay.sends.filter(({ openingId }) => openingId === id);
    lines.push(
      `## ${id}`,
      '',
      `${fits.length} fits, ${sends.length} sent.`,
      '',
      '| t | angle | confidence |',
      '| --- | --- | --- |',
      ...sends.map(
        ({ t, angle, confidence }) =>
          `| ${seconds(t)} | ${angle.toFixed(1)}° | ${confidence.toFixed(2)} |`,
      ),
      '',
    );
  }
  return lines.join('\n').trimEnd();
}
