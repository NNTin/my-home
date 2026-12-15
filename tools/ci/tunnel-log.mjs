#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const USAGE = `tunnel-log.mjs <cloudflared debug log> <stand-in arrivals> <out>

Reads cloudflared's debug log of a pull request's preview and the edge stand-in's arrivals (EDGE_ARRIVALS) and prints,
per tunnel connection, the requests, the answers and the most waiting at once; every window in which a connection
took 2 or more requests and answered nothing for 5 s or more; the requests that reached cloudflared but not the
stand-in; the shapes of cloudflared's debug lines (first word and field names, no value); and its own lines that
are not debug lines (the last 80). <out> gets one line per request and answer: time, connection, Cloudflare's ray
where cloudflared logs one, method or status, and path. No header and no query is kept, and the debug log itself
is never printed or kept: it can hold every request's headers, tokens included.`;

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
    const ray = fieldOf(body, 'cfRay') ?? '';
    const conn = fieldOf(body, 'connIndex');
    if (conn === undefined) continue;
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
  const arrived = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (
      record?.event === 'arrived' &&
      typeof record.path === 'string' &&
      typeof record.at === 'number'
    )
      arrived.push({ at: record.at / 1000, method: record.method, path: record.path });
  }
  return arrived;
}

const seconds = (at) => Date.parse(at) / 1000;

const clock = (at) => new Date(at * 1000).toISOString().slice(11, 19);

export function silences(events, slowSeconds = 5, asked = 2) {
  const found = [];
  const conns = [...new Set(events.map((event) => event.conn))].sort((a, b) => a - b);
  for (const conn of conns) {
    const mine = events
      .filter((event) => event.conn === conn)
      .map((event) => ({ ...event, t: seconds(event.at) }))
      .sort((a, b) => a.t - b.t || (a.kind === 'response' ? -1 : 1));
    let since;
    let sent = [];
    const close = (until) => {
      if (since !== undefined && sent.length >= asked && until - since >= slowSeconds)
        found.push({ conn, from: since, until, sent: sent.length, first: sent[0] });
    };
    for (const event of mine) {
      if (event.kind === 'request') {
        if (since === undefined) since = event.t;
        sent.push(event);
        continue;
      }
      close(event.t);
      since = event.t;
      sent = [];
    }
    close(mine.at(-1)?.t ?? 0);
  }
  return found;
}

export function unarrived(events, arrived, windowSeconds = 3) {
  const left = [...arrived];
  const missing = [];
  for (const event of events.filter((candidate) => candidate.kind === 'request')) {
    const t = seconds(event.at);
    const at = left.findIndex(
      (arrival) => arrival.path === event.path && Math.abs(arrival.at - t) <= windowSeconds,
    );
    if (at < 0) missing.push(event);
    else left.splice(at, 1);
  }
  return missing;
}

export function summarise(events, arrived, { slowSeconds = 5, top = 15 } = {}) {
  const requests = events.filter((event) => event.kind === 'request');
  const lines = [`requests through the tunnel: ${requests.length}`];
  const conns = [...new Set(events.map((event) => event.conn))].sort((a, b) => a - b);
  for (const conn of conns) {
    const mine = events.filter((event) => event.conn === conn);
    let open = 0;
    let most = 0;
    for (const event of [...mine].sort((a, b) => seconds(a.at) - seconds(b.at))) {
      open = Math.max(0, open + (event.kind === 'request' ? 1 : -1));
      most = Math.max(most, open);
    }
    const asked = mine.filter((event) => event.kind === 'request').length;
    lines.push(
      `connection ${conn}: ${asked} requests, ${mine.length - asked} answers, at most ${most} waiting at once`,
    );
  }
  const quiet = silences(events, slowSeconds);
  lines.push(
    `a connection that took 2 or more requests and answered nothing for ${slowSeconds} s or more: ${quiet.length}`,
  );
  for (const { conn, from, until, sent, first } of quiet.slice(0, top))
    lines.push(
      `  connection ${conn} answered nothing for ${until - from} s, ${clock(from)}–${clock(until)} UTC, while it took ${sent} requests (first: ${first.what} ${first.path})`,
    );
  const missing = unarrived(events, arrived);
  lines.push(`reached cloudflared but not the stand-in within 3 s: ${missing.length}`);
  for (const event of missing.slice(0, top))
    lines.push(`  ${event.at} connection ${event.conn} ${event.what} ${event.path}`);
  return lines;
}

export const sanitised = (events) =>
  events.map((event) =>
    [event.at, `connection=${event.conn}`, event.ray && `ray=${event.ray}`, event.what, event.path]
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
