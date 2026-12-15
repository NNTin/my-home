import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  arrivalsOf,
  debugShapes,
  otherLines,
  sanitised,
  silences,
  summarise,
  tunnelEvents,
} from './tunnel-log.mjs';

const headers = 'headers={"Authorization":["Bearer site-secret-token"],"Accept":["*/*"]}';
const request = (at, conn, path) =>
  `${at} DBG GET https://home-pr-1-1.nntin.xyz${path}?token=query-secret HTTP/1.1 connIndex=${conn} content-length=0 event=1 ${headers} host=home-pr-1-1.nntin.xyz ingressRule=0 originService=http://127.0.0.1:8081 path=${path}`;
const response = (at, conn) =>
  `${at} DBG 200 OK connIndex=${conn} content-length=12 event=1 ingressRule=0 originService=http://127.0.0.1:8081`;

const log = [
  '2026-12-15T17:27:05Z INF Registered tunnel connection connIndex=0 location=pdx02 protocol=http2',
  request('2026-12-15T17:34:00Z', 0, '/assets/a.js'),
  response('2026-12-15T17:34:00Z', 0),
  request('2026-12-15T17:34:01Z', 2, '/assets/b.js'),
  request('2026-12-15T17:34:02Z', 2, '/assets/c.webp'),
  response('2026-12-15T17:34:41Z', 2),
  response('2026-12-15T17:34:41Z', 2),
  `2026-12-15T17:34:50Z DBG GET https://x/assets/d.js HTTP/1.1 cfRay=ray-d-DFW connIndex=1 path=/assets/d.js`,
  '2026-12-15T17:35:02Z ERR  error="context canceled" connIndex=2 event=1 ingressRule=0',
  '2026-12-15T17:35:03Z DBG some debug line without a connection',
].join('\n');

const ms = (iso) => Date.parse(iso);
const arrivals = [
  {
    at: ms('2026-12-15T17:34:00.300Z'),
    event: 'arrived',
    ray: '',
    method: 'GET',
    path: '/assets/a.js',
  },
  {
    at: ms('2026-12-15T17:34:00.400Z'),
    event: 'closed',
    ray: '',
    method: 'GET',
    path: '/assets/a.js',
  },
  {
    at: ms('2026-12-15T17:34:40.000Z'),
    event: 'arrived',
    ray: '',
    method: 'GET',
    path: '/assets/b.js',
  },
  {
    at: ms('2026-12-15T17:34:50.500Z'),
    event: 'arrived',
    ray: '',
    method: 'GET',
    path: '/assets/d.js',
  },
]
  .map((record) => JSON.stringify(record))
  .concat(['not json', ''])
  .join('\n');

describe('the tunnel log of a preview', () => {
  const events = tunnelEvents(log);

  it('reads each request and answer with its connection, and a ray where there is one, and keeps no header and no query', () => {
    assert.deepEqual(
      events.map(({ conn, ray, kind, what, path }) => [conn, ray, kind, what, path]),
      [
        [0, '', 'request', 'GET', '/assets/a.js'],
        [0, '', 'response', '200', ''],
        [2, '', 'request', 'GET', '/assets/b.js'],
        [2, '', 'request', 'GET', '/assets/c.webp'],
        [2, '', 'response', '200', ''],
        [2, '', 'response', '200', ''],
        [1, 'ray-d-DFW', 'request', 'GET', '/assets/d.js'],
      ],
    );
    const kept = sanitised(events).join('\n');
    assert.match(kept, /2026-12-15T17:34:01Z connection=2 GET \/assets\/b\.js/);
    assert.match(kept, /connection=1 ray=ray-d-DFW GET \/assets\/d\.js/);
    assert.doesNotMatch(kept, /secret/);
  });

  it('finds a connection that took new requests and answered nothing for 5 s or more, not one merely idle', () => {
    const quiet = silences(events);
    assert.deepEqual(
      quiet.map(({ conn, from, until, sent, first }) => [conn, until - from, sent, first.path]),
      [[2, 40, 2, '/assets/b.js']],
    );
    const idle = tunnelEvents(
      [
        request('2026-12-15T19:28:00Z', 0, '/cancelled'),
        request('2026-12-15T19:28:01Z', 0, '/commit.txt'),
        response('2026-12-15T19:28:01Z', 0),
        request('2026-12-15T19:38:00Z', 0, '/after-ten-idle-minutes'),
        response('2026-12-15T19:38:00Z', 0),
      ].join('\n'),
    );
    assert.deepEqual(silences(idle), []);
  });

  it('names per connection what it carried, its silences, and what never reached the stand-in', () => {
    const lines = summarise(events, arrivalsOf(arrivals));
    assert.deepEqual(lines.slice(0, 5), [
      'requests through the tunnel: 4',
      'connection 0: 1 requests, 1 answers, at most 1 waiting at once',
      'connection 1: 1 requests, 0 answers, at most 1 waiting at once',
      'connection 2: 2 requests, 2 answers, at most 2 waiting at once',
      'a connection that took 2 or more requests and answered nothing for 5 s or more: 1',
    ]);
    assert.ok(
      lines.includes(
        '  connection 2 answered nothing for 40 s, 17:34:01–17:34:41 UTC, while it took 2 requests (first: GET /assets/b.js)',
      ),
    );
    assert.ok(lines.includes('reached cloudflared but not the stand-in within 3 s: 2'));
    assert.ok(lines.includes('  2026-12-15T17:34:01Z connection 2 GET /assets/b.js'));
    assert.ok(lines.includes('  2026-12-15T17:34:02Z connection 2 GET /assets/c.webp'));
    assert.doesNotMatch(lines.join('\n'), /secret/);
  });

  it("keeps cloudflared's own lines, not its debug lines, and no header in them", () => {
    const lines = otherLines(`${log}\n2026-12-15T17:36:00Z WRN odd ${headers} connIndex=1`);
    assert.equal(lines.length, 3);
    assert.match(lines[0] ?? '', /INF Registered tunnel connection/);
    assert.match(lines[1] ?? '', /ERR {2}error="context canceled" connIndex=2/);
    assert.doesNotMatch(lines.join('\n'), /secret|DBG/);
  });

  it('describes the debug lines by their first word and field names only, never a value', () => {
    const lines = debugShapes(log);
    assert.equal(lines[0], 'cloudflared debug lines: 8');
    assert.ok(
      lines.includes(
        '  3 × GET connIndex,content-length,event,host,ingressRule,originService,path',
      ),
    );
    assert.ok(lines.includes('  3 × 200 connIndex,content-length,event,ingressRule,originService'));
    assert.doesNotMatch(lines.join('\n'), /secret|ray-|assets/);
  });
});
