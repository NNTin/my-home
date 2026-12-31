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

const statOf = (record, scene, key) => {
  const run = pageRun(record?.kept, scene);
  return run && runStats(run)[key];
};

const ratioOf = (after, before) =>
  Number.isFinite(after) && Number.isFinite(before) && before > 0 ? after / before : undefined;

function sideOf(job, key, scene) {
  return across(job.runs.map((record) => statOf(record, scene, key)));
}

const numbered = (runs) => new Map(runs.map((record, index) => [record.run ?? index + 1, record]));

function pairsOf(head, base, scene, key) {
  const before = numbered(base.runs);
  return [...numbered(head.runs)]
    .filter(([run]) => before.has(run))
    .map(([run, record]) =>
      ratioOf(statOf(record, scene, key), statOf(before.get(run), scene, key)),
    );
}

export function comparisonOf(head, base) {
  return head.scenes
    .filter((scene) => SCENES.includes(scene))
    .map((scene) => {
      const median = pairsOf(head, base, scene, 'median');
      const p95 = pairsOf(head, base, scene, 'p95');
      return {
        device: head.device,
        scene,
        job: head.job,
        head: head.commit,
        base: base.commit,
        pairs: median.filter((ratio) => ratio !== undefined).length,
        before: { median: sideOf(base, 'median', scene), p95: sideOf(base, 'p95', scene) },
        after: { median: sideOf(head, 'median', scene), p95: sideOf(head, 'p95', scene) },
        ratio: { median: across(median), p95: across(p95) },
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
    `Before: ${commits(cells, 'base')}; after: ${commits(cells, 'head')}. Each job measures both in turn, before and then after, once a run; a pair is one run of each. After ÷ before is the middle of the pairs' ratios, with their range.`,
    '',
    '| Device | Scene | Before, median | After, median | After ÷ before, median | Before, p95 | After, p95 | After ÷ before, p95 | Pairs |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...cells.map((cell) =>
      [
        cell.device,
        cell.scene,
        ms(cell.before.median),
        ms(cell.after.median),
        ratio(cell.ratio.median),
        ms(cell.before.p95),
        ms(cell.after.p95),
        ratio(cell.ratio.p95),
        String(cell.pairs),
      ]
        .join(' | ')
        .replace(/^/, '| ')
        .replace(/$/, ' |'),
    ),
    '',
  ].join('\n');
}
