import {
  PERF_BEAUTIFUL_WHAT_IFS,
  PERF_FAST_WHAT_IFS,
  PERF_SCALE_WHAT_IFS,
  PERF_SCENES,
  type PerfPath,
  type PerfScene,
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

export type Scenes = readonly PerfScene[] | undefined;

export interface Asked {
  step: number | undefined;
  runSeconds: number;
  soakSeconds: number;
  scenes: Scenes;
  refused: string | undefined;
}

function within(value: string | null, least: number, most: number): number | undefined {
  if (value === null || !/^\d+$/.test(value)) return undefined;
  const n = Number(value);
  return n >= least && n <= most ? n : undefined;
}

const isScene = (id: string): id is PerfScene => (PERF_SCENES as readonly string[]).includes(id);

export function scenesAsked(value: string | null): { scenes: Scenes; refused?: string } {
  if (value === null) return { scenes: undefined };
  const ids = value.split(',').map((id) => id.trim());
  const unknown = ids.filter((id) => id !== '' && !isScene(id));
  if (unknown.length > 0)
    return {
      scenes: undefined,
      refused: `The measure page knows no scene ${unknown.map((id) => `"${id}"`).join(', ')}: it knows ${PERF_SCENES.join(', ')}.`,
    };
  const scenes = PERF_SCENES.filter((scene) => ids.includes(scene));
  if (scenes.length === 0)
    return {
      scenes: undefined,
      refused: `The measure page was asked for no scene: it knows ${PERF_SCENES.join(', ')}.`,
    };
  return { scenes };
}

export function asked(search: string): Asked {
  const params = new URLSearchParams(search);
  const { scenes, refused } = scenesAsked(params.get('scenes'));
  const step = within(params.get('step'), 0, PHASES.length - 1);
  const phase = step === undefined ? undefined : PHASES[step];
  const fits =
    phase !== undefined &&
    refused === undefined &&
    planned(phase, scenes).length > 0 &&
    params.get('quality') === phase.tier &&
    params.get('stepdown') === 'off' &&
    (params.get('walk') === 'first') === phase.walk;
  return {
    step: fits ? step : undefined,
    runSeconds: within(params.get('run'), 1, 30) ?? RUN_SECONDS,
    soakSeconds: within(params.get('soak'), 0, 600) ?? SOAK_SECONDS,
    scenes,
    refused,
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

export const wanted = (scenes: Scenes, scene: PerfScene) =>
  scenes === undefined || scenes.includes(scene);

export function planned({ tier, walk }: Phase, scenes?: Scenes): Planned[] {
  const wants = (scene: PerfScene) => wanted(scenes, scene);
  if (walk) {
    const scaled = wants('walk-what-ifs');
    if (!wants(`${tier}-walk`) && !scaled) return [];
    return [
      { kind: 'run', path: 'walk' },
      ...(scaled
        ? PERF_SCALE_WHAT_IFS.map((whatIf): Planned => ({ kind: 'run', path: 'walk', whatIf }))
        : []),
    ];
  }
  const whatIfs = wants('what-ifs');
  const soaks = tier === 'fast' && wants('soak');
  const steps: Planned[] = [];
  if (wants(`${tier}-first`) || whatIfs || soaks) steps.push({ kind: 'run', path: 'first' });
  if (wants(`${tier}-house`)) steps.push({ kind: 'run', path: 'house' });
  if (whatIfs)
    steps.push(
      ...(tier === 'fast' ? PERF_FAST_WHAT_IFS : PERF_BEAUTIFUL_WHAT_IFS).map(
        (whatIf: PerfWhatIf): Planned => ({ kind: 'run', path: 'first', whatIf }),
      ),
    );
  if (soaks) steps.push({ kind: 'soak' });
  return steps;
}

export const loads = (scenes: Scenes): number[] =>
  PHASES.flatMap((phase, step) => (planned(phase, scenes).length > 0 ? [step] : []));

export const seconds = (asked: Asked): number =>
  PHASES.flatMap((phase) => planned(phase, asked.scenes)).reduce(
    (sum, step) =>
      sum + (step.kind === 'soak' ? asked.soakSeconds + asked.runSeconds : asked.runSeconds),
    0,
  );
