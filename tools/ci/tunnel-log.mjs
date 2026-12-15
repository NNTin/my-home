#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const USAGE = `tunnel-log.mjs <cloudflared debug log> <stand-in arrivals> <out>

Reads cloudflared's debug log of a pull request's preview and the edge stand-in's arrivals (EDGE_ARRIVALS) and prints
where each request got to: per tunnel connection the requests, those never answered and those answered after 5 s or
more; the requests that reached cloudflared but never the stand-in; the slowest through the tunnel; and cloudflared's
own lines that are not debug lines (the last 80). <out> gets one line per request and answer: time, connection,
Cloudflare's ray, method or status, and path. No header and no query is kept: the debug log holds every request's
headers, tokens included, and is never printed or kept itself.`;

const METHOD = /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS) (\S+) HTTP\/[\d.]+/;
const STATUS = /^(\d{3})\b/;
const LINE = /^(\S+) (DBG|INF|WRN|ERR) (.*)$/;

const withoutHeaders = (text) => text.replace(/\sheaders=\{.*?\}(?=\s[\w-]+=|\s*$)/, '');

const fieldOf = (text, name) => new RegExp(`(?:^|\\s)${name}=(\\S+)`).exec(text)?.[1];

const pathOf = (target) => {
  try {
    return new URL(target, 'http://tunnel').pathname;
  } catch {
    return target.split('?')[0] ?? target;
  }
};

export function tunnelEvents(text) {
  const events = [];
  for (const line of text.split('\n')) {
    const parsed = LINE.exec(line);
    if (!parsed || parsed[2] !== 'DBG') continue;
    const [, at = '', , rest = ''] = parsed;
    const body = withoutHeaders(rest);
    const ray = fieldOf(body, 'cfRay');
    const conn = fieldOf(body, 'connIndex');
    if (ray === undefined || conn === undefined) continue;
    const asked = METHOD.exec(body);
    if (asked) {
      const path = fieldOf(body, 'path') ?? pathOf(asked[2] ?? '/');
      events.push({ at, conn: Number(conn), ray, kind: 'request', what: asked[1], path });
      continue;
    }
    const answered = STATUS.exec(body);
    if (answered)
      events.push({ at, conn: Number(conn), ray, kind: 'response', what: answered[1], path: '' });
  }
  return events;
}

export function debugShapes(text, top = 8) {
  const shapes = new Map();
  let lines = 0;
  for (const line of text.split('\n')) {
    const parsed = LINE.exec(line);
    if (!parsed || parsed[2] !== 'DBG') continue;
    lines++;
    const body = withoutHeaders(parsed[3] ?? '');
    const first = /^\S*/.exec(body)?.[0] ?? '';
    const word =
      /^[A-Z]+$/.test(first) || /^\d{3}$/.test(first)
        ? first
        : first.replace(/[^A-Za-z]/g, '').slice(0, 20);
    const keys = [
      ...new Set([...body.matchAll(/(?:^|\s)([A-Za-z][\w-]*)=/g)].map((match) => match[1])),
    ].sort();
    const shape = `${word || '(none)'} ${keys.join(',')}`;
    shapes.set(shape, (shapes.get(shape) ?? 0) + 1);
  }
  return [
    `cloudflared debug lines: ${lines}`,
    ...[...shapes]
      .sort((a, b) => b[1] - a[1])
      .slice(0, top)
      .map(([shape, count]) => `  ${count} × ${shape}`),
  ];
}

export function otherLines(text, last = 80) {
  return text
    .split('\n')
    .filter((line) => {
      const parsed = LINE.exec(line);
      return parsed ? parsed[2] !== 'DBG' : line.trim() !== '';
    })
    .slice(-last)
    .map(withoutHeaders);
}

export function arrivalsOf(text) {
  const rays = new Map();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof record?.ray !== 'string' || record.ray === '') continue;
    const seen = rays.get(record.ray) ?? {};
    rays.set(record.ray, { ...seen, [record.event]: record });
  }
  return rays;
}

const seconds = (at) => Date.parse(at) / 1000;

export function summarise(events, arrivals, { slowSeconds = 5, top = 15 } = {}) {
  const requests = new Map();
  for (const event of events) {
    const known = requests.get(event.ray) ?? { ray: event.ray, conn: event.conn };
    if (event.kind === 'request')
      Object.assign(known, { asked: event.at, method: event.what, path: event.path });
    else Object.assign(known, { answered: event.at, status: event.what });
    requests.set(event.ray, known);
  }
  const all = [...requests.values()].filter((request) => request.asked !== undefined);
  const took = (request) =>
    request.answered === undefined ? Infinity : seconds(request.answered) - seconds(request.asked);
  const lines = [`requests through the tunnel: ${all.length}`];
  const conns = [...new Set(all.map((request) => request.conn))].sort((a, b) => a - b);
  for (const conn of conns) {
    const mine = all.filter((request) => request.conn === conn);
    const open = mine.filter((request) => request.answered === undefined).length;
    const slow = mine.filter(
      (request) => Number.isFinite(took(request)) && took(request) >= slowSeconds,
    ).length;
    lines.push(
      `connection ${conn}: ${mine.length} requests, ${open} never answered, ${slow} answered after ${slowSeconds} s or more`,
    );
  }
  const lost = all.filter((request) => !arrivals.has(request.ray));
  lines.push(`reached cloudflared but never the stand-in: ${lost.length}`);
  for (const request of lost.slice(0, top))
    lines.push(`  ${request.asked} connection ${request.conn} ${request.method} ${request.path}`);
  const slowest = all
    .filter((request) => took(request) >= slowSeconds)
    .sort((a, b) => took(b) - took(a))
    .slice(0, top);
  lines.push(`slowest through the tunnel (${slowSeconds} s or more): ${slowest.length}`);
  for (const request of slowest) {
    const time = Number.isFinite(took(request)) ? `${took(request)} s` : 'never answered';
    const stand = arrivals.get(request.ray)?.closed;
    const there = stand
      ? `, ${stand.ms} ms at the stand-in`
      : arrivals.has(request.ray)
        ? ', open at the stand-in'
        : '';
    lines.push(
      `  ${time} connection ${request.conn} ${request.asked} ${request.method} ${request.path}${there}`,
    );
  }
  return lines;
}

export const sanitised = (events) =>
  events.map((event) =>
    [event.at, `connection=${event.conn}`, `ray=${event.ray}`, event.what, event.path]
      .filter(Boolean)
      .join(' '),
  );

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [logFile, arrivalsFile, outFile] = process.argv.slice(2);
  if (logFile === '--help') {
    console.log(USAGE);
  } else if (!logFile || !arrivalsFile || !outFile) {
    console.error(USAGE);
    process.exitCode = 2;
  } else {
    const text = readFileSync(logFile, 'utf8');
    const read = (file) => {
      try {
        return readFileSync(file, 'utf8');
      } catch {
        return '';
      }
    };
    const events = tunnelEvents(text);
    writeFileSync(outFile, `${sanitised(events).join('\n')}\n`);
    console.log(summarise(events, arrivalsOf(read(arrivalsFile))).join('\n'));
    console.log(debugShapes(text).join('\n'));
    console.log(`cloudflared, its lines that are not debug lines:\n${otherLines(text).join('\n')}`);
  }
}
