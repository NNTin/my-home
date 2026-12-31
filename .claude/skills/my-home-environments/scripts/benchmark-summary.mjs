#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import {
  aggregate,
  compare,
  COUNTS,
  GROUPS,
  percent,
  readBaseline,
  readJobs,
} from './benchmark-aggregate.mjs';
import { comparisonTable, readComparison } from './benchmark-compare.mjs';

const WHAT_IFS_SHOWN = 3;

const BUDGETS_MODULE = new URL('../../../../apps/web/src/quality/budgets.ts', import.meta.url);
const WEB_SOURCE = new URL('../../../../apps/web/src/', import.meta.url).href;

let hooked = false;

export async function loadBudgets() {
  if (!hooked) {
    hooked = true;
    registerHooks({
      resolve(specifier, context, next) {
        const relative = specifier.startsWith('.') && context.parentURL?.startsWith(WEB_SOURCE);
        if (relative && !/\.[cm]?[jt]s$/.test(specifier)) return next(`${specifier}.ts`, context);
        return next(specifier, context);
      },
    });
  }
  return (await import(BUDGETS_MODULE.href)).BUDGETS;
}

const NA = '–';
const ms = (value) => (value === undefined ? NA : `${value.toFixed(1)} ms`);
const ranged = (spread) =>
  spread === undefined
    ? NA
    : spread.min === spread.max
      ? ms(spread.value)
      : `${ms(spread.value)} (${spread.min.toFixed(1)}–${spread.max.toFixed(1)})`;
const signed = (value, digits = 0) =>
  `${value < 0 ? '−' : value > 0 ? '+' : '±'}${Math.abs(value).toFixed(digits)}`;
const pct = (value) => (value === undefined ? NA : `${signed(value)} %`);
const count = (value) => Math.round(value).toLocaleString('en-US');
const times = (value) => (value === undefined ? NA : `${value.toFixed(2)}×`);
const row = (cells) => `| ${cells.join(' | ')} |`;
const table = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row)];

function budgetOf(budgets, device, scene, key) {
  const path = scene.split('-')[1];
  if (key === 'drawCalls') return budgets.drawCalls[path === 'house' ? 'whole' : 'default'][device];
  if (key === 'triangles') return budgets.trianglesWhole;
  if (key === 'shadowLights') return budgets.shadowLights[device];
  return undefined;
}

function countCell(spread, budget, change) {
  if (spread === undefined) return NA;
  const value =
    spread.min === spread.max
      ? count(spread.value)
      : `${count(spread.min)} to ${count(spread.max)}, the runs disagree`;
  const marks = [];
  if (budget !== undefined)
    marks.push(spread.max > budget ? `**over ${count(budget)}**` : `≤ ${count(budget)}`);
  if (change !== undefined) marks.push(change === 0 ? '±0' : signed(change));
  return marks.length ? `${value} (${marks.join(', ')})` : value;
}

const sceneName = ({ device, scene }) => `${device} ${scene}`;

const MISSING = 'n/a';

function newCell(spread, change, show = count) {
  if (spread === undefined) return MISSING;
  const value =
    spread.min === spread.max
      ? show(spread.value)
      : `${show(spread.min)} to ${show(spread.max)}, the runs disagree`;
  if (change === undefined) return value;
  return `${value} (${change === 0 ? '±0' : signed(change, show === count ? 0 : 2)})`;
}

const SHADOWS_AND_GEOMETRY = [
  ['viewDrawCalls', 'Draw calls of the view'],
  ['viewTriangles', 'Triangles of the view'],
  ['shadowDrawCalls', 'Shadow draw calls'],
  ['shadowTriangles', 'Shadow triangles'],
  ['shadowMaps', 'Shadow redraws'],
  ['shadowMostDrawCalls', 'Shadow draw calls, most in a frame'],
  ['shadowMostTriangles', 'Shadow triangles, most in a frame'],
  ['overdraw', 'Overdraw'],
  ['lateLinks', 'Programs linked late'],
];

const overdraw = (value) => `${value.toFixed(2)}×`;

function lateCell(geometry, change) {
  const cell = newCell(geometry?.lateLinks, change);
  const names = geometry?.lateLinkNames ?? [];
  return names.length ? `${cell}: ${names.join(', ')}` : cell;
}

function geometryRows(scenes, change) {
  return scenes.map((s) => {
    const g = s.geometry;
    const changed = (key) => change(s)?.geometry?.[key];
    return [
      s.device,
      s.scene,
      ...SHADOWS_AND_GEOMETRY.map(([key]) =>
        key === 'lateLinks'
          ? lateCell(g, changed(key))
          : newCell(g?.[key], changed(key), key === 'overdraw' ? overdraw : count),
      ),
    ];
  });
}

const groupRows = (scenes) =>
  scenes.map((s) => [
    s.device,
    s.scene,
    ...GROUPS.map((group) => newCell(s.geometry?.groups?.[group])),
  ]);

function header(benchmark, baselineRun, hasBaseline) {
  const commit = benchmark.commit ? `\`${benchmark.commit.slice(0, 7)}\`` : 'an unknown commit';
  const branch = benchmark.branch ? ` on \`${benchmark.branch}\`` : '';
  const inputs = benchmark.inputs
    ? `, ${benchmark.inputs.runs} runs × ${benchmark.inputs.runSeconds} s`
    : '';
  const against = hasBaseline
    ? `against run ${baselineRun ?? benchmark.baselineRun ?? 'of the baseline'}`
    : 'no baseline';
  return `Commit ${commit}${branch}${inputs}, ${against}.`;
}

function whatIfLine(whatIfs) {
  const groups = new Map();
  for (const whatIf of whatIfs) {
    const key = `${whatIf.device} ${whatIf.tier}${whatIf.path === 'walk' ? ' walk' : ''}`;
    groups.set(key, [...(groups.get(key) ?? []), whatIf]);
  }
  const parts = [...groups].map(([key, list]) => {
    const changes = list
      .map((w) => ({ id: w.whatIf, change: percent(w.now?.value, w.median?.value) }))
      .filter((w) => w.change !== undefined)
      .sort((a, b) => a.change - b.change)
      .slice(0, WHAT_IFS_SHOWN)
      .map((w) => `${w.id} ${pct(w.change)}`);
    return `${key}: ${changes.length ? changes.join(', ') : NA}`;
  });
  return `**What-ifs** (median against now, the first view or the walk; the ${WHAT_IFS_SHOWN} largest gains): ${parts.join('; ')}.`;
}

function soakLine(soaks) {
  const parts = soaks.map(
    (s) =>
      `${s.device}, after ${s.seconds ?? NA} s of turning: median ${ms(s.before.median?.value)} → ${ms(s.after.median?.value)} (${pct(percent(s.before.median?.value, s.after.median?.value))}), p95 ${ms(s.before.p95?.value)} → ${ms(s.after.p95?.value)} (${pct(percent(s.before.p95?.value, s.after.p95?.value))})`,
  );
  return `**Soak**: ${parts.join('; ')}.`;
}

export function summary(benchmark, { baseline, baselineRun, budgets, artifact } = {}) {
  const against = compare(benchmark, baseline);
  const change = (s) => against?.scenes.find((c) => c.device === s.device && c.scene === s.scene);
  const lines = [
    '## Rendering benchmark',
    '',
    header(benchmark, baselineRun, Boolean(against)),
    '',
  ];

  const gpu = benchmark.scenes.some((s) => s.gpuMedian !== undefined);
  const head = ['Device', 'Scene', 'Median', 'p95', 'Worst', ...(gpu ? ['GPU'] : [])];
  head.push('Median ÷ reference');
  if (against) head.push('Against the baseline (÷ reference)');
  const frameRows = benchmark.scenes.map((s) => {
    const cells = [s.device, s.scene, ranged(s.median), ranged(s.p95), ranged(s.worst)];
    if (gpu) cells.push(ranged(s.gpuMedian));
    cells.push(times(s.relative.median));
    if (against) {
      const c = change(s);
      cells.push(c?.new ? 'new' : `median ${pct(c?.median)}, p95 ${pct(c?.p95)}`);
    }
    return cells;
  });
  lines.push('### Frame time', '', ...table(head, frameRows), '');
  const notes = [];
  if (against?.missing.length)
    notes.push(`Not measured this time: ${against.missing.map(sceneName).join(', ')}.`);
  const short = benchmark.scenes.filter((s) => s.missingRuns > 0);
  if (short.length)
    notes.push(
      `Runs without the scene: ${short.map((s) => `${sceneName(s)} (${s.missingRuns})`).join(', ')}.`,
    );
  const failed = benchmark.jobs.filter((job) => job.errors.length);
  if (failed.length)
    notes.push(
      `Errors: ${failed.map((job) => `${job.job ?? job.device} ${job.errors.length}`).join(', ')}.`,
    );
  if (notes.length) lines.push(...notes, '');

  const countRows = benchmark.scenes.map((s) => [
    s.device,
    s.scene,
    ...COUNTS.map((key) =>
      countCell(
        s.counts[key],
        budgets && budgetOf(budgets, s.device, s.scene, key),
        change(s)?.counts?.[key],
      ),
    ),
  ]);
  lines.push(
    '### Counts',
    '',
    ...table(
      ['Device', 'Scene', 'Draw calls', 'Triangles', 'Programs', 'Lights with a shadow'],
      countRows,
    ),
    '',
  );

  lines.push(
    '### Shadows and geometry',
    '',
    ...table(
      ['Device', 'Scene', ...SHADOWS_AND_GEOMETRY.map(([, name]) => name)],
      geometryRows(benchmark.scenes, change),
    ),
    '',
    "Shadows: summed over the run, a point light's six faces one redraw. The view: the last frame without its shadow passes. Overdraw: shaded fragments of the opaque pass ÷ pixels, and the triangles by group: one counting draw after the run.",
    '',
    '### Triangles by group',
    '',
    ...table(['Device', 'Scene', ...GROUPS], groupRows(benchmark.scenes)),
    '',
  );

  const loadRows = benchmark.loads.map((l) => [
    l.device,
    l.tier,
    ranged(l.firstFrameMs),
    ranged(l.settledMs),
  ]);
  lines.push(
    '### Loading',
    '',
    ...table(['Device', 'Tier', 'First frame', 'Settled'], loadRows),
    '',
  );

  if (benchmark.whatIfs.length) lines.push(whatIfLine(benchmark.whatIfs), '');
  if (benchmark.soaks.length) lines.push(soakLine(benchmark.soaks), '');
  lines.push(
    `Everything else (each run's page data and report, the reference times, \`benchmark.json\`): ${artifact ?? 'the artifact `benchmark` of this run'}.`,
  );
  return `${lines.join('\n')}\n`;
}

const USAGE = `Usage: benchmark-summary.mjs --jobs DIR --out DIR --commit SHA --branch NAME [--baseline FILE] [--baseline-run ID]

Merges every job.json under --jobs into --out/benchmark.json and writes --out/summary.md, against the
baseline benchmark.json when --baseline names one that exists ("no baseline" otherwise).`;

export function parseCli(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      jobs: { type: 'string' },
      baseline: { type: 'string' },
      out: { type: 'string' },
      commit: { type: 'string' },
      branch: { type: 'string' },
      'baseline-run': { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) return { help: true };
  const missing = ['jobs', 'out', 'commit', 'branch'].filter((name) => !values[name]);
  if (missing.length)
    throw new Error(`${missing.map((name) => `--${name}`).join(', ')} missing\n${USAGE}`);
  return {
    jobs: values.jobs,
    baseline: values.baseline,
    out: values.out,
    commit: values.commit,
    branch: values.branch,
    baselineRun: values['baseline-run'] || undefined,
  };
}

const runLink = (env) =>
  env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
    ? `the artifact \`benchmark\` of [this run](${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID})`
    : undefined;

export async function main(argv, env = process.env) {
  const cli = parseCli(argv);
  if (cli.help) {
    console.log(USAGE);
    return;
  }
  const baseline = readBaseline(cli.baseline);
  const benchmark = aggregate(readJobs(cli.jobs), {
    commit: cli.commit,
    branch: cli.branch,
    baselineRun: baseline ? cli.baselineRun : undefined,
  });
  const text = summary(benchmark, {
    baseline,
    baselineRun: cli.baselineRun,
    budgets: await loadBudgets(),
    artifact: runLink(env),
  });
  const comparison = readComparison(cli.jobs);
  mkdirSync(cli.out, { recursive: true });
  writeFileSync(
    join(cli.out, 'benchmark.json'),
    `${JSON.stringify(comparison.length ? { ...benchmark, comparison } : benchmark, null, 2)}\n`,
  );
  writeFileSync(
    join(cli.out, 'summary.md'),
    comparison.length ? `${text}\n${comparisonTable(comparison)}` : text,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
