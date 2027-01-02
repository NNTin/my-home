export const REPORT_ONLY_ROWS = ['GPU time of a frame, by kind', 'Last move'];

const MODEL = /^\| Model /;

const rowOf = (line, name) => line.startsWith(`| ${name} |`);

export function copiedTable(text, device, { counters }) {
  const lines = text.trimEnd().split('\n');
  const reportOnly = REPORT_ONLY_ROWS.map(
    (name) => lines.filter((line) => rowOf(line, name)).length,
  );
  const fixed = lines.filter(
    (line) => !MODEL.test(line) && !REPORT_ONLY_ROWS.some((name) => rowOf(line, name)),
  );
  const wanted = fixed.some((line) => rowOf(line, 'Texture files')) ? 29 : 28;
  const once = counters ? 1 : 0;
  const ok =
    lines[0] === `| \`?perf=1\` | Measured | Budget (${device}) |` &&
    lines[1] === '| --- | --- | --- |' &&
    fixed.length === wanted &&
    reportOnly.every((n) => n === once) &&
    lines.every((line) => line.startsWith('| ') && line.endsWith(' |'));
  const told = REPORT_ONLY_ROWS.map((name, i) => `${name} ×${reportOnly[i]}`).join(', ');
  const models = lines.filter((line) => MODEL.test(line)).length;
  return {
    ok,
    lines,
    detail:
      `${lines.length} lines: ${fixed.length} of ${wanted} fixed, ${models} models, ` +
      `report-only ${told} (${once} each ${counters ? 'with' : 'before'} the move counters), ` +
      `"${lines[0] ?? ''}"`,
  };
}
