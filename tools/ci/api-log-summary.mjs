#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const USAGE = `Reads the api's log (pino JSON lines, a pod prefix allowed) on stdin and prints its slowest requests:
the slowest single requests with their time, per method and path (no query) the count, total and worst time,
and every warning or error the api logged, with its time.`;

const pathOf = (url) => (url ?? '').split('?')[0];

export function summarise(text, { slowest = 15 } = {}) {
  const asked = new Map();
  const done = [];
  const warned = [];
  for (const line of text.split('\n')) {
    const at = line.indexOf('{');
    if (at < 0) continue;
    let entry;
    try {
      entry = JSON.parse(line.slice(at));
    } catch {
      continue;
    }
    if (entry.level >= 40 && entry.msg)
      warned.push(
        `${entry.level >= 50 ? 'error' : 'warning'}  ${new Date(entry.time).toISOString()} ${entry.msg}`,
      );
    if (entry.req?.url) asked.set(entry.reqId, `${entry.req.method} ${pathOf(entry.req.url)}`);
    else if (typeof entry.responseTime === 'number' && asked.has(entry.reqId))
      done.push({ time: entry.time, ms: entry.responseTime, what: asked.get(entry.reqId) });
  }
  const byPath = new Map();
  for (const { ms, what } of done) {
    const row = byPath.get(what) ?? { what, count: 0, total: 0, worst: 0 };
    row.count++;
    row.total += ms;
    row.worst = Math.max(row.worst, ms);
    byPath.set(what, row);
  }
  const lines = [`${done.length} requests answered`];
  for (const { time, ms, what } of [...done].sort((a, b) => b.ms - a.ms).slice(0, slowest))
    lines.push(`slowest  ${new Date(time).toISOString()} ${Math.round(ms)} ms ${what}`);
  for (const row of [...byPath.values()].sort((a, b) => b.total - a.total).slice(0, slowest))
    lines.push(
      `by path  ${row.what}: ${row.count} requests, ${Math.round(row.total)} ms in all, worst ${Math.round(row.worst)} ms`,
    );
  lines.push(...warned);
  return lines.join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.argv[2] === '--help') console.log(USAGE);
  else console.log(summarise(readFileSync(0, 'utf8')));
}
