import {
  PERF_BEAUTIFUL_WHAT_IFS,
  PERF_FAST_WHAT_IFS,
  PERF_PATHS,
  PERF_SCALE_WHAT_IFS,
  PERF_TIERS,
  MEASURED_PERF_VERSION,
  MeasuredPerf,
  type PerfBoot,
  type PerfKept,
  type PerfMeasured,
  type PerfPath,
  type PerfRun,
  type PerfScene,
  type PerfTier,
  type PerfWhatIf,
} from '@my-home/shared/perf-measure';

import { loads, PHASES, wanted, type Phase, type Planned, type Scenes } from './plan';

export const NOT_AVAILABLE = 'not available';
const SAME = '—';
const NONE = 'none';

export interface PerfContext {
  commit: string | undefined;
  time: Date;
  device: string;
  gpu: string | undefined;
  viewport: { width: number; height: number };
  devicePixelRatio: number;
  graphics: string;
  timerQuery: boolean;
  runSeconds: number;
  soakSeconds: number;
}

export interface Spread {
  count: number;
  median: number;
  p95: number;
  worst: number;
}

export function percentile(values: readonly number[], p: number): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

export function spread(values: readonly number[]): Spread | undefined {
  const median = percentile(values, 0.5);
  const p95 = percentile(values, 0.95);
  if (median === undefined || p95 === undefined) return undefined;
  return { count: values.length, median, p95, worst: Math.max(...values) };
}

export const intervals = (times: readonly number[]) =>
  times.slice(1).map((time, i) => time - (times[i] ?? time));

export const ms = (value: number | undefined) =>
  value === undefined || !Number.isFinite(value) ? NOT_AVAILABLE : `${value.toFixed(1)} ms`;

const signed = (value: number, digits: number) =>
  `${value < 0 ? '−' : '+'}${Math.abs(value).toFixed(digits)}`;

export function delta(from: number | undefined, to: number | undefined): string {
  if (from === undefined || to === undefined || !(from > 0)) return NOT_AVAILABLE;
  const change = to - from;
  return `${signed(change, 1)} ms (${signed((100 * change) / from, 0)}%)`;
}

const count = (value: number) => value.toLocaleString('en-US');
const counted = (value: number | undefined) => (value === undefined ? NOT_AVAILABLE : count(value));
const megabytes = (bytes: number | undefined) =>
  bytes === undefined ? NOT_AVAILABLE : `${(bytes / 1_000_000).toFixed(1)} MB`;

const TIER: Record<PerfTier, string> = { fast: 'Fast', beautiful: 'Beautiful' };
const PATH: Record<PerfPath, string> = {
  first: 'The first view, turning',
  house: 'The whole house, turning',
  walk: 'A walk, forward and turning',
};
const WHAT_IF: Record<PerfWhatIf, string> = {
  'shadows-off': 'Shadows off',
  'lamps-2': 'Two lamps instead of the pool',
  'lamps-0': 'No lamps',
  'ratio-1': 'Pixel ratio 1',
  'scale-0.5': 'Render scale 0.5',
  'moving-scale-1': 'Moving frames at full size',
  'fxaa-off': 'Antialiasing (FXAA) off',
  'environment-off': 'Environment light off',
  'grading-off': 'Output grading off',
  'shadow-pcss-off': 'Contact hardening off',
  'bloom-off': 'Bloom off',
  'surface-noise-off': 'Surface noise off',
  'room-reflections-off': 'Room reflections off',
  'probe-off': 'Room light probe off',
  'lamps-baked': 'Lamp light baked (Interior)',
};

export const runName = (tier: PerfTier, step: Planned, soakSeconds: number): string =>
  step.kind === 'soak'
    ? `${TIER[tier]}, ${PATH.first.toLowerCase()}, after ${soakSeconds} s of turning without a pause`
    : `${TIER[tier]}, ${PATH[step.path].toLowerCase()}${step.whatIf ? `, what if: ${WHAT_IF[step.whatIf]}` : ''}`;

const row = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;
const table = (head: readonly string[], rows: readonly (readonly string[])[]) => [
  row(head),
  row(head.map(() => '---')),
  ...rows.map(row),
];

const plain = (run: PerfRun) => run.whatIf === undefined && !run.afterSoak;
const found = (runs: readonly PerfRun[], tier: PerfTier, path: PerfPath) =>
  runs.find((run) => plain(run) && run.tier === tier && run.path === path);

function pathRow(tier: PerfTier, path: PerfPath, run: PerfRun | undefined): string[] {
  const frames = run && spread(run.frameMs);
  const gpu = run && spread(run.gpuMs);
  return [
    TIER[tier],
    PATH[path],
    frames ? count(frames.count) : NOT_AVAILABLE,
    ms(frames?.median),
    ms(frames?.p95),
    ms(frames?.worst),
    ms(gpu?.median),
    run ? count(run.drawCalls) : NOT_AVAILABLE,
    run ? count(run.triangles) : NOT_AVAILABLE,
    run ? `${run.pointLights} and ${run.shadowLights}` : NOT_AVAILABLE,
  ];
}

function baked(run: PerfRun | undefined): string {
  if (!run) return NOT_AVAILABLE;
  const { bake } = run;
  if (!bake) return NONE;
  return `${count(bake.count)} slices, ${ms(bake.ms)} in all, the longest ${ms(bake.slowestMs)}`;
}

function whatIfRow(
  name: string,
  run: PerfRun | undefined,
  now: PerfRun | undefined,
  same = false,
): string[] {
  const frames = run && spread(run.frameMs);
  const gpu = run && spread(run.gpuMs);
  const base = now && spread(now.frameMs);
  const baseGpu = now && spread(now.gpuMs);
  return [
    name,
    ms(frames?.median),
    same ? SAME : delta(base?.median, frames?.median),
    ms(gpu?.median),
    same ? SAME : delta(baseGpu?.median, gpu?.median),
    same ? SAME : ms(run?.switchMs),
    same ? SAME : counted(run?.switchLinks),
    same ? SAME : baked(run),
  ];
}

const WHAT_IF_HEAD = [
  'Change',
  'Median',
  'Against now',
  'GPU time, median',
  'Against now',
  'First frame after the change',
  'Programs linked by the change',
  'Lamp bake of the change',
];

function whatIfTable(
  runs: readonly PerfRun[],
  tier: PerfTier,
  ids: readonly PerfWhatIf[],
  path: PerfPath = 'first',
) {
  const now = found(runs, tier, path);
  return table(WHAT_IF_HEAD, [
    whatIfRow('Now', now, now, true),
    ...ids.map((id) =>
      whatIfRow(
        WHAT_IF[id],
        runs.find((run) => run.whatIf === id && run.tier === tier && run.path === path),
        now,
      ),
    ),
  ]);
}

function soakRows(runs: readonly PerfRun[], seconds: number): string[][] {
  const before = found(runs, 'fast', 'first');
  const after = runs.find((run) => run.afterSoak);
  const cells = (name: string, run: PerfRun | undefined) => {
    const frames = run && spread(run.frameMs);
    return [name, ms(frames?.median), ms(frames?.p95), ms(frames?.worst)];
  };
  const a = before && spread(before.frameMs);
  const b = after && spread(after.frameMs);
  return [
    cells('Before', before),
    cells(`After ${seconds} s of turning without a pause`, after),
    ['Change', delta(a?.median, b?.median), delta(a?.p95, b?.p95), delta(a?.worst, b?.worst)],
  ];
}

const captured = (captures: PerfBoot['reflections']) =>
  captures
    ? `${count(captures.count)} in ${ms(captures.ms)}, the slowest ${ms(captures.slowestMs)}`
    : NOT_AVAILABLE;

function bootRow({ tier, walk }: Phase, boot: PerfBoot | undefined): string[] {
  const name = `${TIER[tier]}${walk ? ', walking' : ''}`;
  if (!boot) return [name, ...Array.from({ length: 11 }, () => NOT_AVAILABLE)];
  const slowest = boot.uploads.slowest.map((u) => `${u.size}: ${ms(u.ms)}`).join(', ');
  return [
    name,
    ms(boot.firstFrameMs),
    ms(boot.settledMs),
    ms(boot.compileMs),
    count(boot.compileRuns),
    count(boot.programs),
    count(boot.textures),
    boot.uploads.count ? `${count(boot.uploads.count)} in ${ms(boot.uploads.ms)}` : NOT_AVAILABLE,
    slowest || NOT_AVAILABLE,
    captured(boot.reflections),
    captured(boot.probes),
    megabytes(boot.heapBytes),
  ];
}

function ratios(runs: readonly PerfRun[]): string {
  const now = found(runs, 'fast', 'first');
  const changed = runs.find((run) => run.whatIf === 'ratio-1');
  if (!now) return NOT_AVAILABLE;
  return changed ? `${now.pixelRatio}; ${changed.pixelRatio} in its what-if` : `${now.pixelRatio}`;
}

function about(context: PerfContext, runs: readonly PerfRun[], scenes: Scenes): string[] {
  const { viewport } = context;
  return table(
    ['', ''],
    [
      ['Commit', context.commit ? context.commit.slice(0, 7) : NOT_AVAILABLE],
      ['Time', context.time.toISOString()],
      ['Device', context.device],
      ['GPU', context.gpu ?? NOT_AVAILABLE],
      ['Screen', `${viewport.width}×${viewport.height} css px, ×${context.devicePixelRatio}`],
      ['Pixel ratio of the view', ratios(runs)],
      ['Graphics settings', context.graphics],
      [
        'GPU time per frame',
        context.timerQuery ? 'measured (EXT_disjoint_timer_query_webgl2)' : NOT_AVAILABLE,
      ],
      [
        'Runs',
        `${context.runSeconds} s each; the continuous motion before the last one: ${context.soakSeconds} s`,
      ],
      ...(scenes ? [['Scenes', scenes.join(', ')]] : []),
    ],
  );
}

function longFrames({ longFrames: long }: PerfKept): string[] {
  if (!long.supported)
    return [`${NOT_AVAILABLE[0]?.toUpperCase()}${NOT_AVAILABLE.slice(1)} in this browser.`];
  const rows = long.longest.map((f) => [ms(f.ms), ms(f.blockingMs), f.script || NOT_AVAILABLE]);
  return [
    `Over 50 ms: ${count(long.count)}, ${ms(long.ms)} in all. The longest:`,
    '',
    ...table(['Duration', 'Blocking', 'Script'], rows.length ? rows : [['none', 'none', 'none']]),
  ];
}

const section = (heading: string, body: readonly string[]) => [heading, '', ...body, ''];

export function perfReport(context: PerfContext, kept: PerfKept, scenes?: Scenes): string {
  const { runs } = kept;
  const wants = (scene: PerfScene) => wanted(scenes, scene);
  const paths = PERF_TIERS.flatMap((tier) =>
    PERF_PATHS.filter((path) => wants(`${tier}-${path}`)).map((path) =>
      pathRow(tier, path, found(runs, tier, path)),
    ),
  );
  const loaded = loads(scenes).flatMap((step) => PHASES[step] ?? []);
  return [
    '### Frame time on this device (`/?perf=measure`)',
    '',
    ...about(context, runs, scenes),
    '',
    ...(paths.length
      ? section(
          '#### Frame time by tier and path',
          table(
            [
              'Tier',
              'Path',
              'Frames',
              'Median',
              'p95',
              'Worst',
              'GPU time, median',
              'Draw calls',
              'Triangles',
              'Point lights and lights with a shadow',
            ],
            paths,
          ),
        )
      : []),
    ...(wants('what-ifs')
      ? [
          ...section(
            '#### What if (fast tier, the first view turning)',
            whatIfTable(runs, 'fast', PERF_FAST_WHAT_IFS),
          ),
          ...section(
            '#### What if (beautiful tier, the first view turning)',
            whatIfTable(runs, 'beautiful', PERF_BEAUTIFUL_WHAT_IFS),
          ),
        ]
      : []),
    ...(wants('walk-what-ifs')
      ? PERF_TIERS.flatMap((tier) =>
          section(
            `#### What if (${tier} tier, a walk)`,
            whatIfTable(runs, tier, PERF_SCALE_WHAT_IFS, 'walk'),
          ),
        )
      : []),
    ...(wants('soak')
      ? section(
          '#### After continuous motion (fast tier, the first view turning)',
          table(['', 'Median', 'p95', 'Worst'], soakRows(runs, context.soakSeconds)),
        )
      : []),
    '#### Loading',
    '',
    ...table(
      [
        'Load',
        'First frame',
        'Settled',
        'Shader compile',
        'Compile runs',
        'Programs',
        'GPU textures',
        'Texture uploads timed',
        'The slowest',
        'Room reflection captures',
        'Room light probes',
        'JS heap',
      ],
      loaded.map((phase) =>
        bootRow(
          phase,
          kept.boots.find((boot) => boot.tier === phase.tier && boot.walk === phase.walk),
        ),
      ),
    ),
    '',
    '#### Long animation frames',
    '',
    ...longFrames(kept),
    '',
    'Frame time: from one drawn frame of the view to the next. Programs linked by the change: from the change to the start of its run. Lamp bake of the change: the slices the lamp bake ran on the main thread before the run, which waits for the bake to end. First frame and Settled: from the start of the page. Texture uploads: the calls made after this page attached, as the main thread waited for them. A run that was not drawn in its tier from start to end is left out.',
  ].join('\n');
}

export function perfData(context: PerfContext, kept: PerfKept, scenes?: Scenes): PerfMeasured {
  const { commit, gpu, time, ...rest } = context;
  return MeasuredPerf.parse({
    v: MEASURED_PERF_VERSION,
    ...(scenes && { scenes }),
    context: {
      ...rest,
      time: time.toISOString(),
      ...(commit !== undefined && { commit }),
      ...(gpu !== undefined && { gpu }),
    },
    kept,
  });
}
