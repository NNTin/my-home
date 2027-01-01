import { middle } from './benchmark-aggregate.mjs';
import { measureGaps, MEASURE_LOADS, MEASURE_SCENES } from './perf-measure-table.mjs';
import { DEVICES } from './perf-plan.mjs';

export const USAGE = `benchmark.sh <preview|staging> --device desktop|phone --scenes <id,...> --out DIR
  [--job NAME] [--runs N] [--run-seconds S] [--soak-seconds S] [--base-site ORIGIN]

One benchmark job: opens /?perf=measure&scenes=... --runs times (1 to 5, default 3), each in a fresh
context of the device, and draws the reference scene before the first run and after the last. Writes
run-<n>.json, run-<n>.md, reference.json and job.json (as benchmark-summary.mjs reads it) to DIR, the job
named --job (default: the device and the tier, the scene or the scenes). Scenes: ${MEASURE_SCENES.join(', ')}.
--run-seconds is the page's run= (1 to 30, default 4), --soak-seconds its soak= (0 to 600, default 0).
--base-site is the origin of a second site, the commit to compare with (like http://localhost:8082): each run
opens both in the same browser, the base first in odd runs and the environment's site first in even ones, and the base's runs go to
DIR/base/run-<n>.json|md and its record to DIR/base.json, beside job.json.
Exits 1 for an incomplete page, a page error or a page that did not load, never for a number.`;

const RANGES = {
  runs: { least: 1, most: 5, fallback: 3 },
  'run-seconds': { least: 1, most: 30, fallback: 4 },
  'soak-seconds': { least: 0, most: 600, fallback: 0 },
};
const VALUES = ['device', 'scenes', 'out', 'job', 'base-site', ...Object.keys(RANGES)];

function origin(value) {
  if (value === undefined) return undefined;
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (!url || !/^https?:$/.test(url.protocol) || url.origin !== value.replace(/\/$/, ''))
    throw new Error(`--base-site is an origin, like http://localhost:8082, not '${value}'`);
  return url.origin;
}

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
  const scenes = MEASURE_SCENES.filter((scene) => ids.includes(scene));
  if (given.job !== undefined && !/^[a-z0-9][a-z0-9-]*$/.test(given.job))
    throw new Error(`--job is a name of lower-case letters, digits and dashes, not '${given.job}'`);
  return {
    job: given.job ?? jobName(given.device, scenes),
    device: given.device,
    scenes,
    runs: whole('runs', given.runs),
    runSeconds: whole('run-seconds', given['run-seconds']),
    soakSeconds: whole('soak-seconds', given['soak-seconds']),
    out: given.out,
    ...(given['base-site'] !== undefined && { baseSite: origin(given['base-site']) }),
  };
}

export const pairOrder = (run) => (run % 2 === 1 ? ['base', 'head'] : ['head', 'base']);

export async function exchangeToken(base, githubToken, fetchImpl = fetch) {
  if (!githubToken) throw new Error(`--base-site needs GH_TOKEN, to sign in at ${base}`);
  const response = await fetchImpl(`${base}/agent-auth/token`, {
    method: 'POST',
    headers: { authorization: `Bearer ${githubToken}` },
    redirect: 'manual',
    signal: AbortSignal.timeout(30_000),
  });
  const answer = await response.json().catch(() => undefined);
  if (response.status !== 200 || typeof answer?.access_token !== 'string')
    throw new Error(`${base} gave no site token: HTTP ${response.status}`);
  return answer.access_token;
}

export function jobName(device, scenes) {
  const tier = ['fast', 'beautiful'].find((name) =>
    ['first', 'house', 'walk'].every((path) => scenes.includes(`${name}-${path}`)),
  );
  if (tier && scenes.length === 3) return `${device}-${tier}`;
  return `${device}-${scenes.join('-')}`;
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

const RUNS = { 'what-ifs': 2 + 14 + 6, 'walk-what-ifs': 2 * (1 + 2), soak: 2 };

export function loadsOf(scenes) {
  return Object.values(MEASURE_LOADS).filter((needs) =>
    needs.some((scene) => scenes.includes(scene)),
  ).length;
}

const recordSeconds = (limits, scene, runSeconds) =>
  scene.endsWith('-walk') || scene === 'walk-what-ifs'
    ? Math.max(runSeconds, limits.record)
    : runSeconds;

export function runLimitSeconds(limits, { scenes, runSeconds, soakSeconds }, factor = 1) {
  const runs = scenes.reduce(
    (sum, scene) =>
      sum + (RUNS[scene] ?? 1) * (limits.run + recordSeconds(limits, scene, runSeconds)),
    0,
  );
  const soak = scenes.includes('soak') ? soakSeconds : 0;
  return Math.round(factor * (limits.load * loadsOf(scenes) + runs + soak));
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
    complete:
      table !== undefined && gaps.length === 0 && value !== undefined && !problem && !errors.length,
    errors,
    problems,
    data: value,
  };
}

export const referenceOf = ({ before = [], after = [] }) => ({
  beforeMs: middle(before) ?? null,
  afterMs: middle(after) ?? null,
});

export function jobRecord({ options, runs, reference, problems = [] }) {
  const commit = runs.map((run) => run.data?.context?.commit).find(Boolean);
  const errors = [
    ...problems,
    ...runs.flatMap((run) => run.problems.map((problem) => `run ${run.run}: ${problem}`)),
  ];
  return {
    job: options.job,
    device: options.device,
    scenes: options.scenes,
    inputs: {
      runs: options.runs,
      runSeconds: options.runSeconds,
      soakSeconds: options.soakSeconds,
    },
    commit: commit ?? null,
    reference: referenceOf(reference),
    runs: runs
      .filter((run) => run.complete)
      .map(({ run, seconds, data }) => ({ run, seconds, context: data.context, kept: data.kept })),
    failed: runs
      .filter((run) => !run.complete)
      .map(({ run, seconds, problems: told }) => ({ run, seconds, problems: told })),
    errors,
    ok: errors.length === 0 && runs.length === options.runs && runs.every((run) => run.complete),
  };
}

export const exitCode = (job) => (job.ok ? 0 : 1);
