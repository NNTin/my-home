import { measureGaps, MEASURE_LOADS, MEASURE_SCENES } from './perf-measure-table.mjs';
import { DEVICES } from './perf-plan.mjs';

export const USAGE = `benchmark.sh <preview|staging> --device desktop|phone --scenes <id,...> --out DIR
  [--runs N] [--run-seconds S] [--soak-seconds S]

One benchmark job: opens /?perf=measure&scenes=... --runs times (1 to 5, default 3), each in a fresh
context of the device, and draws the reference scene before the first run and after the last. Writes
run-<n>.json, run-<n>.md, reference.json and job.json to DIR. Scenes: ${MEASURE_SCENES.join(', ')}.
--run-seconds is the page's run= (1 to 30, default 4), --soak-seconds its soak= (0 to 600, default 0).
Exits 1 for an incomplete page, a page error or a page that did not load, never for a number.`;

const RANGES = {
  runs: { least: 1, most: 5, fallback: 3 },
  'run-seconds': { least: 1, most: 30, fallback: 4 },
  'soak-seconds': { least: 0, most: 600, fallback: 0 },
};
const VALUES = ['device', 'scenes', 'out', ...Object.keys(RANGES)];

function whole(name, value) {
  const { least, most, fallback } = RANGES[name];
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value) || Number(value) < least || Number(value) > most)
    throw new Error(`--${name} is a whole number from ${least} to ${most}, not '${value}'`);
  return Number(value);
}

export function parseBenchmarkArgs(args) {
  const given = {};
  for (let at = 0; at < args.length; at++) {
    const arg = args[at] ?? '';
    const [flag, inline] = arg.split(/=(.*)/s);
    const name = flag?.startsWith('--') ? flag.slice(2) : undefined;
    if (name === undefined || !VALUES.includes(name)) throw new Error(`unexpected '${arg}'`);
    const value = inline ?? args[++at];
    if (value === undefined || value.startsWith('--')) throw new Error(`--${name} needs a value`);
    given[name] = value;
  }
  for (const name of ['device', 'scenes', 'out'])
    if (given[name] === undefined) throw new Error(`--${name} is required`);
  if (!Object.hasOwn(DEVICES, given.device))
    throw new Error(`--device is ${Object.keys(DEVICES).join(' or ')}, not '${given.device}'`);
  const ids = given.scenes.split(',').map((id) => id.trim());
  const unknown = ids.filter((id) => !MEASURE_SCENES.includes(id));
  if (unknown.length) throw new Error(`--scenes: no scene ${unknown.join(', ')}`);
  return {
    device: given.device,
    scenes: MEASURE_SCENES.filter((scene) => ids.includes(scene)),
    runs: whole('runs', given.runs),
    runSeconds: whole('run-seconds', given['run-seconds']),
    soakSeconds: whole('soak-seconds', given['soak-seconds']),
    out: given.out,
  };
}

export function measurePath({ scenes, runSeconds, soakSeconds }, homeId) {
  const query = new URLSearchParams({
    perf: 'measure',
    scenes: scenes.join(','),
    run: String(runSeconds),
    soak: String(soakSeconds),
    home: homeId,
  });
  return `/?${query}`;
}

const RUNS = { 'what-ifs': 2 + 12 + 3, soak: 2 };

export function loadsOf(scenes) {
  return Object.values(MEASURE_LOADS).filter((needs) =>
    needs.some((scene) => scenes.includes(scene)),
  ).length;
}

export function runLimitSeconds(limits, { scenes, runSeconds, soakSeconds }, factor = 1) {
  const runs = scenes.reduce((sum, scene) => sum + (RUNS[scene] ?? 1), 0);
  const soak = scenes.includes('soak') ? soakSeconds : 0;
  return Math.round(
    factor * (limits.load * loadsOf(scenes) + (limits.run + runSeconds) * runs + soak),
  );
}

export const overRun = (run, { runs, scenes }, seconds, status) =>
  `run ${run} of ${runs} (scenes ${scenes.join(', ')}) ran over its ${seconds} s${status ? ` at "${status}"` : ''} (benchmark-limits.json)`;

function parsed(data, scenes) {
  if (data === undefined) return { value: undefined, problem: 'gave no JSON' };
  try {
    const value = JSON.parse(data);
    if (value?.v !== 1 || typeof value.context !== 'object' || typeof value.kept !== 'object')
      return { value: undefined, problem: 'gave JSON that is not the measured data' };
    if (JSON.stringify(value.scenes) !== JSON.stringify(scenes))
      return { value, problem: `ran the scenes ${value.scenes?.join(', ')}, not those asked for` };
    return { value };
  } catch {
    return { value: undefined, problem: 'gave JSON that does not parse' };
  }
}

export function runRecord(run, scenes, { table, data, errors = [], failure, seconds }) {
  const gaps = table === undefined ? [] : measureGaps(table, scenes);
  const { value, problem } = parsed(data, scenes);
  const problems = [
    ...(failure ? [failure] : []),
    ...(failure === undefined && table === undefined ? ['gave no table'] : []),
    ...gaps,
    ...(failure === undefined && problem ? [problem] : []),
    ...errors.map((error) => `page error: ${error}`),
  ];
  return {
    run,
    seconds: Math.round(seconds * 10) / 10,
    complete: table !== undefined && gaps.length === 0 && value !== undefined && !problem,
    errors,
    problems,
    data: value,
  };
}

export function jobRecord({ options, runs, reference, problems = [] }) {
  const commit = runs.map((run) => run.data?.context?.commit).find(Boolean);
  const all = [
    ...problems,
    ...runs.flatMap((run) => run.problems.map((p) => `run ${run.run}: ${p}`)),
  ];
  return {
    device: options.device,
    scenes: options.scenes,
    inputs: {
      runs: options.runs,
      runSeconds: options.runSeconds,
      soakSeconds: options.soakSeconds,
    },
    commit: commit ?? null,
    reference,
    runs,
    errors: runs.flatMap((run) => run.errors.map((error) => ({ run: run.run, error }))),
    problems: all,
    ok: all.length === 0 && runs.length === options.runs,
  };
}

export const exitCode = (job) => (job.ok ? 0 : 1);
