export const FRAME_MS = 1000 / 60;
export const MATERIAL_SHARE = 0.1;
export const MATERIAL_MS = FRAME_MS * MATERIAL_SHARE;

export function dragPath(steps = 60, reach = 0.3) {
  return Array.from({ length: steps }, (_, k) => {
    const along = Math.round(reach * Math.sin((2 * Math.PI * (k + 1)) / steps) * 1000) / 1000 + 0;
    return [along, along];
  });
}

export function stats(values) {
  const known = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!known.length) return { n: 0, median: null, p95: null, max: null };
  const at = (p) => known[Math.min(known.length - 1, Math.floor(p * known.length))];
  return { n: known.length, median: at(0.5), p95: at(0.95), max: known.at(-1) };
}

export const intervals = (stamps) => stamps.slice(1).map((stamp, i) => stamp - stamps[i]);

export function runOf({ report, frames, stamps }) {
  return {
    drags: report.drags,
    commits: report.commits,
    rebuilds: report.rebuilds,
    frames,
    static: stats(report.static),
    dynamic: stats(report.dynamic),
    collision: stats(report.collision),
    frame: stats(intervals(stamps)),
  };
}

const range = (values) => {
  const known = values.filter((value) => value !== null);
  return known.length ? { min: Math.min(...known), max: Math.max(...known) } : null;
};

export function spread(runs, part, measure) {
  return range(runs.map((run) => run[part][measure]));
}

export function verdict(runs, threshold = MATERIAL_MS) {
  const medians = spread(runs, 'static', 'median');
  const p95s = spread(runs, 'static', 'p95');
  if (!medians || !p95s) return { decision: 'inconclusive', reason: 'no world rebuild was timed' };
  if (medians.min >= threshold)
    return {
      decision: 'go',
      reason: `every run's median static rebuild, at least ${ms(medians.min)}, reaches ${ms(threshold)}`,
    };
  if (p95s.max < threshold)
    return {
      decision: 'no-go',
      reason: `every run's p95 static rebuild, at most ${ms(p95s.max)}, stays below ${ms(threshold)}`,
    };
  return {
    decision: 'inconclusive',
    reason: `static rebuilds straddle ${ms(threshold)}: medians ${ms(medians.min)}–${ms(medians.max)}, p95 up to ${ms(p95s.max)}`,
  };
}

export const ms = (value) => (value === null ? '–' : `${value.toFixed(2)} ms`);

const pair = ({ median, p95 }) => `${ms(median)} / ${ms(p95)}`;

export function table(sections) {
  const rows = sections.flatMap(({ label, kind, runs }) =>
    runs.map(
      (run, i) =>
        `| ${label} | ${kind} ${i + 1} | ${run.drags} | ${run.commits} | ${run.rebuilds} | ${run.frames} | ` +
        `${pair(run.static)} | ${pair(run.dynamic)} | ${pair(run.collision)} | ${pair(run.frame)} |`,
    ),
  );
  return [
    '| profile | run | drag events | committed updates | world rebuilds | frames drawn | static (median / p95) | dynamic (median / p95) | collision (median / p95) | frame interval (median / p95) |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

export const noLinks = (runs) => runs.every((run) => run.linked === 0);

export function linksTold(runs) {
  return runs
    .map((run) => {
      if (run.linked === null) return 'not counted: the page has no tally of linkProgram';
      const notes = [
        run.programsNet === run.linked ? '' : `programs alive ${signed(run.programsNet)}`,
        run.linkedNames.length ? `linked: ${run.linkedNames.join(', ')}` : '',
        run.late.length ? `late: ${run.late.join(', ')}` : '',
      ].filter(Boolean);
      return `${run.linked}${notes.length ? ` (${notes.join('; ')})` : ''}`;
    })
    .join(', ');
}

const signed = (value) => (value > 0 ? `+${value}` : String(value));
