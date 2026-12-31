import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { across, DEVICES, runStats, SCENES } from './benchmark-aggregate.mjs';

export const BASE_RECORD = 'base.json';
export const BASE_DIR = 'base';

const pageRun = (kept, scene) => {
  const [tier, path] = scene.split('-');
  return kept?.runs.find(
    (run) => run.whatIf === undefined && !run.afterSoak && run.tier === tier && run.path === path,
  );
};

export const LEAST_FRAME_TIMES = 3;
export const LEAST_WALK_FRAME_TIMES = 5;
export const TOO_FEW = 'too few frames';
export const MEASURED = 'measured';

export const statisticOf = (scene) => (scene.endsWith('-walk') ? 'mean' : 'median');
export const leastFrameTimesOf = (scene) =>
  statisticOf(scene) === 'mean' ? LEAST_WALK_FRAME_TIMES : LEAST_FRAME_TIMES;

const mean = (values) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : undefined;

function frameOf(record, scene) {
  const run = pageRun(record?.kept, scene);
  if (!run) return { count: 0, time: undefined, p95: undefined };
  const stats = runStats(run);
  return {
    count: run.frameMs.length,
    time: statisticOf(scene) === 'mean' ? mean(run.frameMs) : stats.median,
    p95: stats.p95,
  };
}

const ratioOf = (after, before) =>
  Number.isFinite(after) && Number.isFinite(before) && before > 0 ? after / before : undefined;

const numbered = (runs) => new Map(runs.map((record, index) => [record.run ?? index + 1, record]));

function pairsOf(head, base, scene) {
  const before = numbered(base.runs);
  return [...numbered(head.runs)]
    .filter(([run]) => before.has(run))
    .map(([run, record]) => ({
      before: frameOf(before.get(run), scene),
      after: frameOf(record, scene),
    }));
}

export function comparisonOf(head, base) {
  return head.scenes
    .filter((scene) => SCENES.includes(scene))
    .map((scene) => {
      const pairs = pairsOf(head, base, scene);
      const least = leastFrameTimesOf(scene);
      const enough =
        pairs.length > 0 &&
        pairs.every((pair) => pair.before.count >= least && pair.after.count >= least);
      const side = (key) => ({
        time: across(pairs.map((pair) => pair[key].time)),
        p95: across(pairs.map((pair) => pair[key].p95)),
      });
      const ratios = (key) =>
        across(pairs.map((pair) => ratioOf(pair.after[key], pair.before[key])));
      return {
        device: head.device,
        scene,
        job: head.job,
        head: head.commit,
        base: base.commit,
        statistic: statisticOf(scene),
        pairs: pairs.length,
        fewestFrameTimes: Math.min(
          ...pairs.flatMap((pair) => [pair.before.count, pair.after.count]),
          pairs.length ? Infinity : 0,
        ),
        verdict: enough ? MEASURED : TOO_FEW,
        before: side('before'),
        after: side('after'),
        ...(enough && { ratio: { time: ratios('time'), p95: ratios('p95') } }),
      };
    });
}

const byCell = (a, b) =>
  DEVICES.indexOf(a.device) - DEVICES.indexOf(b.device) ||
  SCENES.indexOf(a.scene) - SCENES.indexOf(b.scene);

export function readComparison(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true })
    .filter((file) => basename(file) === BASE_RECORD)
    .sort()
    .flatMap((file) => {
      const job = join(dir, dirname(file), 'job.json');
      if (!existsSync(job)) return [];
      const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
      return comparisonOf(read(job), read(join(dir, file)));
    })
    .sort(byCell);
}

const NOT_AVAILABLE = 'n/a';
const NO_VERDICT = `${TOO_FEW}, no verdict`;
const ms = (value) => (value === undefined ? NOT_AVAILABLE : `${value.value.toFixed(1)} ms`);
const ratio = (value) =>
  value === undefined
    ? NOT_AVAILABLE
    : `${value.value.toFixed(3)} (${value.min.toFixed(3)}–${value.max.toFixed(3)})`;
const commits = (cells, key) =>
  [...new Set(cells.map((cell) => cell[key]).filter(Boolean))]
    .map((sha) => `\`${sha.slice(0, 7)}\``)
    .join(', ') || 'an unknown commit';

export function comparisonTable(cells) {
  if (cells.length === 0) return '';
  return [
    '### Before → after on the same runner',
    '',
    `Before: ${commits(cells, 'base')}; after: ${commits(cells, 'head')}. Each job measures both in turn once a run, before first in odd runs and after first in even ones; a pair is one run of each. A scene is its runs' median frame time, a walk their mean (the window's time over its frames). After ÷ before is the middle of the pairs' ratios, with their range; a cell where a run of either side has fewer than ${LEAST_FRAME_TIMES} frame times, or a walk fewer than ${LEAST_WALK_FRAME_TIMES}, has ${NO_VERDICT}.`,
    '',
    '| Device | Scene | Of | Before | After | After ÷ before | Before, p95 | After, p95 | After ÷ before, p95 | Pairs |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...cells.map((cell) =>
      [
        cell.device,
        cell.scene,
        cell.statistic,
        ms(cell.before.time),
        ms(cell.after.time),
        cell.ratio ? ratio(cell.ratio.time) : NO_VERDICT,
        ms(cell.before.p95),
        ms(cell.after.p95),
        cell.ratio ? ratio(cell.ratio.p95) : NO_VERDICT,
        String(cell.pairs),
      ]
        .join(' | ')
        .replace(/^/, '| ')
        .replace(/$/, ' |'),
    ),
    '',
  ].join('\n');
}
