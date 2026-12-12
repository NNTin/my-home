import { KEPT_RUNS_VERSION, KeptRuns } from '@my-home/shared/hud-measure';

export type RunKind = 'orbit' | 'walk';

export interface Run {
  kind: RunKind;
  effects: boolean;
  frameTimes: readonly number[];
  sakugaFrames: number;
  sakugaMs: number;
  fired: number;
}

export interface Rest {
  when: string;
  frames: number;
  seconds: number;
  running: boolean;
  unsettled?: boolean;
}

export { KEPT_RUNS_VERSION, KeptRuns };

export interface HudContext {
  commit: string | undefined;
  time: Date;
  device: string;
  viewport: { width: number; height: number };
  devicePixelRatio: number;
  reducedMotion: boolean;
  calm: boolean;
  hud: boolean;
  core: boolean;
}

export const intervals = (times: readonly number[]) =>
  times.slice(1).map((time, i) => time - times[i]!);

export function percentile(values: readonly number[], p: number): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

const ms = (value: number | undefined) => (value === undefined ? '–' : `${value.toFixed(1)} ms`);
const yes = (value: boolean) => (value ? 'yes' : 'no');
const NAMES: Record<RunKind, string> = {
  orbit: 'Orbit (the camera turns by script)',
  walk: 'Walk (forward and turning, first person)',
};

export function hudReport(
  context: HudContext,
  runs: readonly Run[],
  rests: readonly Rest[],
): string {
  const lines = [
    '### HUD: measurement on this device (`/?hud=measure`)',
    '',
    '| | |',
    '| --- | --- |',
    `| Commit | ${context.commit ? context.commit.slice(0, 7) : 'unknown'} |`,
    `| Time | ${context.time.toISOString()} |`,
    `| Device | ${context.device} |`,
    `| Screen | ${context.viewport.width}×${context.viewport.height} css px, ×${context.devicePixelRatio} |`,
    `| Reduced motion | ${yes(context.reducedMotion)} |`,
    `| Effects | ${context.calm ? 'off (calm): the runs with effects drew none' : 'on'} |`,
    `| Sakuga | ${!context.core ? 'not loaded' : context.hud ? 'core and sakuga-hud loaded' : 'core only: sakuga-hud did not load'} |`,
    '',
    '| Run | Effects over the view | 3D frames | 3D frame time p50 | p95 | Sakuga frames | Sakuga time per frame |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const run of runs) {
    const gaps = intervals(run.frameTimes);
    lines.push(
      `| ${NAMES[run.kind]} | ${run.effects ? `${run.fired} fired (a burst, a puff and a word, 4 a second)` : 'none'} | ${
        run.frameTimes.length
      } | ${ms(percentile(gaps, 0.5))} | ${ms(percentile(gaps, 0.95))} | ${run.sakugaFrames} | ${
        run.sakugaFrames ? ms(run.sakugaMs / run.sakugaFrames) : '–'
      } |`,
    );
  }
  lines.push(
    '',
    '| Asleep at rest (C1) | Sakuga frames | Still asking for a frame |',
    '| --- | --- | --- |',
  );
  for (const rest of rests)
    lines.push(
      `| ${rest.when} (${rest.seconds} s, nothing used${
        rest.unsettled ? '; the effects had not ended after 30 s' : ''
      }) | ${rest.frames} | ${yes(rest.running)} |`,
    );
  const counted = rests.filter((rest) => !rest.unsettled);
  const asleep = counted.length > 0 && counted.every((rest) => rest.frames === 0 && !rest.running);
  const verdict =
    counted.length === 0
      ? 'could not be checked: the effects never ended'
      : asleep
        ? 'holds: no Sakuga frame at rest'
        : 'does not hold: the Sakuga clock ran at rest';
  lines.push(
    '',
    `Each run is 5 s. 3D frame time: from one drawn frame of the view to the next. C1 ${verdict}.`,
  );
  return lines.join('\n');
}
