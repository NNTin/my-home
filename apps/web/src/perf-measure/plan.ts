import {
  PERF_BEAUTIFUL_WHAT_IFS,
  PERF_FAST_WHAT_IFS,
  type PerfPath,
  type PerfTier,
  type PerfWhatIf,
} from '@my-home/shared/perf-measure';

export interface Phase {
  tier: PerfTier;
  walk: boolean;
}

export const PHASES: readonly Phase[] = [
  { tier: 'fast', walk: false },
  { tier: 'fast', walk: true },
  { tier: 'beautiful', walk: false },
  { tier: 'beautiful', walk: true },
];

export const RUN_SECONDS = 4;
export const SOAK_SECONDS = 120;

export interface Asked {
  step: number | undefined;
  runSeconds: number;
  soakSeconds: number;
}

function within(value: string | null, least: number, most: number): number | undefined {
  if (value === null || !/^\d+$/.test(value)) return undefined;
  const n = Number(value);
  return n >= least && n <= most ? n : undefined;
}

export function asked(search: string): Asked {
  const params = new URLSearchParams(search);
  const step = within(params.get('step'), 0, PHASES.length - 1);
  const phase = step === undefined ? undefined : PHASES[step];
  const fits =
    phase !== undefined &&
    params.get('quality') === phase.tier &&
    params.get('stepdown') === 'off' &&
    (params.get('walk') === 'first') === phase.walk;
  return {
    step: fits ? step : undefined,
    runSeconds: within(params.get('run'), 1, 30) ?? RUN_SECONDS,
    soakSeconds: within(params.get('soak'), 0, 600) ?? SOAK_SECONDS,
  };
}

export function phaseUrl(href: string, step: number): string {
  const phase = PHASES[step];
  if (!phase) throw new Error(`the measure page has no step ${step}`);
  const url = new URL(href);
  url.searchParams.set('perf', 'measure');
  url.searchParams.set('step', String(step));
  url.searchParams.set('quality', phase.tier);
  url.searchParams.set('stepdown', 'off');
  url.searchParams.set('hints', 'off');
  if (phase.walk) url.searchParams.set('walk', 'first');
  else url.searchParams.delete('walk');
  return url.href;
}

export type Planned = { kind: 'run'; path: PerfPath; whatIf?: PerfWhatIf } | { kind: 'soak' };

export function planned({ tier, walk }: Phase): Planned[] {
  if (walk) return [{ kind: 'run', path: 'walk' }];
  const paths: Planned[] = [
    { kind: 'run', path: 'first' },
    { kind: 'run', path: 'house' },
  ];
  const whatIfs = (ids: readonly PerfWhatIf[]) =>
    ids.map((whatIf): Planned => ({ kind: 'run', path: 'first', whatIf }));
  if (tier !== 'fast') return [...paths, ...whatIfs(PERF_BEAUTIFUL_WHAT_IFS)];
  return [...paths, ...whatIfs(PERF_FAST_WHAT_IFS), { kind: 'soak' }];
}

export const seconds = (asked: Asked): number =>
  PHASES.flatMap(planned).reduce(
    (sum, step) =>
      sum + (step.kind === 'soak' ? asked.soakSeconds + asked.runSeconds : asked.runSeconds),
    0,
  );
