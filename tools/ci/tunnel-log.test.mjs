import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  arrivalsOf,
  debugShapes,
  otherLines,
  sanitised,
  summarise,
  tunnelEvents,
} from './tunnel-log.mjs';

const headers = 'headers={"Authorization":["Bearer site-secret-token"],"Accept":["*/*"]}';
const request = (at, ray, conn, path) =>
  `${at} DBG GET https://home-pr-1-1.nntin.xyz${path}?token=query-secret HTTP/1.1 cfRay=${ray} connIndex=${conn} content-length=0 event=1 ${headers} host=home-pr-1-1.nntin.xyz ingressRule=0 originService=http://127.0.0.1:8081 path=${path}`;
const response = (at, ray, conn, status) =>
  `${at} DBG ${status} OK cfRay=${ray} connIndex=${conn} content-length=12 event=1 ${headers} ingressRule=0 originService=http://127.0.0.1:8081`;

const log = [
  '2026-12-15T17:27:05Z INF Registered tunnel connection connIndex=0 location=pdx02 protocol=http2',
  request('2026-12-15T17:34:00Z', 'ray-a-DFW', 0, '/assets/a.js'),
  response('2026-12-15T17:34:00Z', 'ray-a-DFW', 0, 200),
  request('2026-12-15T17:34:01Z', 'ray-b-DFW', 2, '/assets/b.js'),
  response('2026-12-15T17:34:41Z', 'ray-b-DFW', 2, 200),
  request('2026-12-15T17:34:02Z', 'ray-c-LHR', 2, '/assets/c.webp'),
  '2026-12-15T17:35:02Z ERR  error="context canceled" connIndex=2 event=1 ingressRule=0',
  '2026-12-15T17:35:03Z DBG some debug line without a ray',
].join('\n');

const arrivals = [
  { at: 1, event: 'arrived', ray: 'ray-a-DFW', method: 'GET', path: '/assets/a.js' },
  {
    at: 2,
    event: 'closed',
    ray: 'ray-a-DFW',
    method: 'GET',
    path: '/assets/a.js',
    status: 200,
    ms: 3,
  },
  { at: 3, event: 'arrived', ray: 'ray-b-DFW', method: 'GET', path: '/assets/b.js' },
  {
    at: 4,
    event: 'closed',
    ray: 'ray-b-DFW',
    method: 'GET',
    path: '/assets/b.js',
    status: 200,
    ms: 40,
  },
]
  .map((record) => JSON.stringify(record))
  .concat(['not json', ''])
  .join('\n');

describe('the tunnel log of a preview', () => {
  const events = tunnelEvents(log);

  it('reads each request and answer with its connection and ray, and keeps no header and no query', () => {
    assert.deepEqual(
      events.map(({ conn, ray, kind, what, path }) => [conn, ray, kind, what, path]),
      [
        [0, 'ray-a-DFW', 'request', 'GET', '/assets/a.js'],
        [0, 'ray-a-DFW', 'response', '200', ''],
        [2, 'ray-b-DFW', 'request', 'GET', '/assets/b.js'],
        [2, 'ray-b-DFW', 'response', '200', ''],
        [2, 'ray-c-LHR', 'request', 'GET', '/assets/c.webp'],
      ],
    );
    const kept = sanitised(events).join('\n');
    assert.match(kept, /2026-12-15T17:34:01Z connection=2 ray=ray-b-DFW GET \/assets\/b\.js/);
    assert.doesNotMatch(kept, /secret/);
  });

  it('names per connection what was never answered or slow, and what never reached the stand-in', () => {
    const lines = summarise(events, arrivalsOf(arrivals));
    assert.deepEqual(lines.slice(0, 3), [
      'requests through the tunnel: 3',
      'connection 0: 1 requests, 0 never answered, 0 answered after 5 s or more',
      'connection 2: 2 requests, 1 never answered, 1 answered after 5 s or more',
    ]);
    assert.ok(lines.includes('reached cloudflared but never the stand-in: 1'));
    assert.ok(lines.includes('  2026-12-15T17:34:02Z connection 2 GET /assets/c.webp'));
    assert.ok(lines.includes('slowest through the tunnel (5 s or more): 2'));
    assert.ok(
      lines.includes('  never answered connection 2 2026-12-15T17:34:02Z GET /assets/c.webp'),
    );
    assert.ok(
      lines.includes(
        '  40 s connection 2 2026-12-15T17:34:01Z GET /assets/b.js, 40 ms at the stand-in',
      ),
    );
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
    assert.equal(lines[0], 'cloudflared debug lines: 6');
    assert.ok(
      lines.includes(
        '  3 × GET cfRay,connIndex,content-length,event,host,ingressRule,originService,path',
      ),
    );
    assert.ok(
      lines.includes('  2 × 200 cfRay,connIndex,content-length,event,ingressRule,originService'),
    );
    assert.ok(lines.includes('  1 × some '));
    assert.doesNotMatch(lines.join('\n'), /secret|ray-|assets/);
  });
});
