import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

export const BENCHMARK_VERSION = 1;
export const DEVICES = ['desktop', 'phone'];
export const TIERS = ['fast', 'beautiful'];
export const PATHS = ['first', 'house', 'walk'];
export const SCENES = TIERS.flatMap((tier) => PATHS.map((path) => `${tier}-${path}`));
export const COUNTS = ['drawCalls', 'triangles', 'programs', 'shadowLights'];
export const GROUPS = ['shell', 'furniture', 'openings', 'outdoors', 'models', 'tufts', 'other'];
export const GEOMETRY = {
  viewDrawCalls: (run) => run.view?.drawCalls,
  viewTriangles: (run) => run.view?.triangles,
  shadowDrawCalls: (run) => run.shadows?.drawCalls,
  shadowTriangles: (run) => run.shadows?.triangles,
  shadowMaps: (run) => run.shadows?.maps,
  shadowMostDrawCalls: (run) => run.shadows?.mostDrawCalls,
  shadowMostTriangles: (run) => run.shadows?.mostTriangles,
  overdraw: (run) => run.overdraw,
  lateLinks: (run) => run.lateLinks?.length,
};

function geometryOf(runs) {
  const values = Object.fromEntries(
    Object.entries(GEOMETRY).map(([key, read]) => [key, across(runs.map(read))]),
  );
  const groups = Object.fromEntries(
    GROUPS.map((group) => [group, across(runs.map((run) => run.groups?.[group]))]),
  );
  const names = [...new Set(runs.flatMap((run) => run.lateLinks ?? []))].sort();
  return { ...values, groups, lateLinkNames: names };
}

export function percentile(values, p) {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

export function middle(values) {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (sorted.length === 0) return undefined;
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : ((sorted[half - 1] ?? 0) + (sorted[half] ?? 0)) / 2;
}

export function across(values) {
  const finite = values.filter((value) => Number.isFinite(value));
  const value = middle(finite);
  if (value === undefined) return undefined;
  return { value, min: Math.min(...finite), max: Math.max(...finite) };
}

export function runStats(run) {
  return {
    median: percentile(run.frameMs, 0.5),
    p95: percentile(run.frameMs, 0.95),
    worst: run.frameMs.length ? Math.max(...run.frameMs) : undefined,
    gpuMedian: percentile(run.gpuMs, 0.5),
  };
}

export const referenceMs = (job) => middle([job.reference?.beforeMs, job.reference?.afterMs]);

const plain = (run) => run.whatIf === undefined && !run.afterSoak;
const bootOf = (kept, tier, walk) =>
  kept.boots.find((boot) => boot.tier === tier && boot.walk === walk);
const byScene = (a, b) =>
  DEVICES.indexOf(a.device) - DEVICES.indexOf(b.device) ||
  SCENES.indexOf(a.scene) - SCENES.indexOf(b.scene);

function checkJob(job, where) {
  const problems = [];
  if (!DEVICES.includes(job?.device)) problems.push(`device is not one of ${DEVICES.join(', ')}`);
  if (!Array.isArray(job?.scenes)) problems.push('scenes is not a list');
  if (!Array.isArray(job?.runs)) problems.push('runs is not a list');
  else if (
    !job.runs.every((run) => Array.isArray(run?.kept?.runs) && Array.isArray(run.kept.boots))
  )
    problems.push('a run has no page data (kept.runs, kept.boots)');
  if (problems.length) throw new Error(`${where}: ${problems.join('; ')}`);
}

function sceneOf(job, kept, tier, path, reference) {
  const pageRuns = kept.map((data) =>
    data.runs.find((run) => plain(run) && run.tier === tier && run.path === path),
  );
  const measured = pageRuns.filter(Boolean);
  const stats = measured.map(runStats);
  const pick = (key) => across(stats.map((stat) => stat[key]));
  const counts = {
    drawCalls: across(measured.map((run) => run.drawCalls)),
    triangles: across(measured.map((run) => run.triangles)),
    programs: across(kept.map((data) => bootOf(data, tier, path === 'walk')?.programs)),
    shadowLights: across(measured.map((run) => run.shadowLights)),
  };
  const median = pick('median');
  const p95 = pick('p95');
  const divided = (value) =>
    value === undefined || !(reference > 0) ? undefined : value / reference;
  return {
    device: job.device,
    scene: `${tier}-${path}`,
    job: job.job,
    runs: measured.length,
    missingRuns: pageRuns.length - measured.length,
    median,
    p95,
    worst: pick('worst'),
    gpuMedian: pick('gpuMedian'),
    relative: { median: divided(median?.value), p95: divided(p95?.value) },
    counts,
    geometry: geometryOf(measured),
  };
}

function loadsOf(job, kept) {
  const tiers = TIERS.filter((tier) => job.scenes.some((scene) => scene.startsWith(`${tier}-`)));
  return tiers.map((tier) => {
    const boots = kept.map((data) => bootOf(data, tier, false)).filter(Boolean);
    return {
      device: job.device,
      tier,
      firstFrameMs: across(boots.map((boot) => boot.firstFrameMs)),
      settledMs: across(boots.map((boot) => boot.settledMs)),
      compileMs: across(boots.map((boot) => boot.compileMs)),
      heapBytes: across(boots.map((boot) => boot.heapBytes)),
    };
  });
}

function whatIfsOf(job, kept) {
  const found = new Map();
  for (const data of kept)
    for (const run of data.runs) {
      if (run.whatIf === undefined) continue;
      const key = `${run.tier} ${run.path} ${run.whatIf}`;
      found.set(key, [...(found.get(key) ?? []), { run, data }]);
    }
  return [...found.values()].map((pairs) => {
    const { tier, path, whatIf } = pairs[0].run;
    const nows = pairs.map(({ data }) =>
      data.runs.find((run) => plain(run) && run.tier === tier && run.path === path),
    );
    return {
      device: job.device,
      tier,
      path,
      whatIf,
      median: across(pairs.map(({ run }) => runStats(run).median)),
      now: across(nows.filter(Boolean).map((run) => runStats(run).median)),
    };
  });
}

function soakOf(job, kept) {
  const afters = kept.map((data) => data.runs.find((run) => run.afterSoak)).filter(Boolean);
  if (afters.length === 0) return undefined;
  const befores = kept
    .map((data) =>
      data.runs.find((run) => plain(run) && run.tier === 'fast' && run.path === 'first'),
    )
    .filter(Boolean);
  const of = (runs, key) => across(runs.map((run) => runStats(run)[key]));
  return {
    device: job.device,
    seconds: job.inputs?.soakSeconds,
    before: { median: of(befores, 'median'), p95: of(befores, 'p95') },
    after: { median: of(afters, 'median'), p95: of(afters, 'p95') },
  };
}

export function aggregate(jobs, { commit, branch, baselineRun } = {}) {
  const scenes = [];
  const loads = [];
  const whatIfs = [];
  const soaks = [];
  const meta = [];
  for (const [index, job] of jobs.entries()) {
    checkJob(job, job?.job ?? `job ${index + 1}`);
    const kept = job.runs.map((run) => run.kept);
    const reference = referenceMs(job);
    meta.push({
      job: job.job,
      device: job.device,
      scenes: job.scenes,
      commit: job.commit,
      inputs: job.inputs,
      reference: { ...job.reference, ms: reference },
      runs: job.runs.length,
      errors: job.errors ?? [],
    });
    for (const id of job.scenes.filter((scene) => SCENES.includes(scene))) {
      const [tier, path] = id.split('-');
      if (scenes.some((s) => s.device === job.device && s.scene === id))
        throw new Error(`${job.device} ${id} is measured by two jobs`);
      scenes.push(sceneOf(job, kept, tier, path, reference));
    }
    loads.push(...loadsOf(job, kept));
    whatIfs.push(...whatIfsOf(job, kept));
    const soak = soakOf(job, kept);
    if (soak) soaks.push(soak);
  }
  return {
    v: BENCHMARK_VERSION,
    commit: commit ?? meta[0]?.commit,
    branch,
    baselineRun,
    inputs: meta[0]?.inputs,
    jobs: meta,
    scenes: scenes.sort(byScene),
    loads,
    whatIfs,
    soaks,
  };
}

export const percent = (from, to) =>
  from === undefined || to === undefined || !(from > 0) ? undefined : (100 * (to - from)) / from;

export function compare(benchmark, baseline) {
  if (!baseline) return undefined;
  const find = (device, scene) =>
    baseline.scenes.find((s) => s.device === device && s.scene === scene);
  const scenes = benchmark.scenes.map((now) => {
    const was = find(now.device, now.scene);
    if (!was) return { device: now.device, scene: now.scene, new: true };
    const counts = Object.fromEntries(
      COUNTS.map((key) => {
        const a = was.counts?.[key]?.value;
        const b = now.counts[key]?.value;
        return [key, a === undefined || b === undefined ? undefined : b - a];
      }),
    );
    const geometry = Object.fromEntries(
      Object.keys(GEOMETRY).map((key) => {
        const a = was.geometry?.[key]?.value;
        const b = now.geometry?.[key]?.value;
        return [key, a === undefined || b === undefined ? undefined : b - a];
      }),
    );
    return {
      device: now.device,
      scene: now.scene,
      new: false,
      median: percent(was.relative?.median, now.relative.median),
      p95: percent(was.relative?.p95, now.relative.p95),
      counts,
      geometry,
    };
  });
  const missing = baseline.scenes
    .filter(
      (was) => !benchmark.scenes.some((s) => s.device === was.device && s.scene === was.scene),
    )
    .sort(byScene)
    .map(({ device, scene }) => ({ device, scene }));
  return { scenes, missing };
}

export function readJobs(dir) {
  return readdirSync(dir, { recursive: true })
    .filter((file) => basename(file) === 'job.json')
    .sort()
    .map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')));
}

export function readBaseline(file) {
  if (!file || !existsSync(file)) return undefined;
  const baseline = JSON.parse(readFileSync(file, 'utf8'));
  return baseline?.v === BENCHMARK_VERSION && Array.isArray(baseline.scenes) ? baseline : undefined;
}
