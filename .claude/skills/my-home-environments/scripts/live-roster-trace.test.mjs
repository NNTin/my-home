import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EventEmitter } from 'node:events';
import {
  pageVerdict,
  peerTrace,
  rosterTrace,
  rosterVerdict,
  watchLeases,
} from './live-roster-trace.mjs';

const at = (ms, ...entries) => ({ at: 1000 + ms, entries });
const walker = { id: 'walker-0001', quality: '', category: 'person' };
const self = { id: 'mine-000001', quality: '', category: 'person' };

describe('the trace of a wait for the roster', () => {
  it('tells two markers that become one from the own lease that returned meanwhile', () => {
    const samples = [at(0, walker, self), at(100, walker, self), at(200, walker)];
    const leases = [{ at: 1150, status: 201, ids: ['mine-000001'] }];
    assert.equal(
      rosterTrace(samples, leases, 1000),
      'counted over time: 2 (0 ms–100 ms), 1 (200 ms–200 ms); ' +
        'entries: walker-0001 person from 0 ms, mine-000001 person from 0 ms; ' +
        'own lease: mine-000001 (201) at 150 ms',
    );
  });

  it('counts neither last-known nor agents, and says when nothing was seen or leased', () => {
    const resting = { id: 'cat-0000001', quality: 'last-known', category: 'pet' };
    const agent = { id: 'agent-00001', quality: '', category: 'agent' };
    assert.equal(
      rosterTrace([at(0), at(100, resting, agent)], [], 1000),
      'counted over time: 0 (0 ms–100 ms); ' +
        'entries: cat-0000001 pet last-known from 100 ms, agent-00001 agent from 100 ms; ' +
        'own lease: no lease',
    );
    assert.equal(
      rosterTrace([], [], 0),
      'counted over time: no sample; entries: none; own lease: no lease',
    );
  });
});

describe('the verdict of a wait for the roster', () => {
  const agent = { id: 'agent-00001', quality: '', category: 'agent' };
  const resting = { id: 'cat-0000001', quality: 'last-known', category: 'pet' };

  it('passes at the first sample the page counted right before the deadline, however late it is read', () => {
    const samples = [at(0, walker, agent), at(100, walker, agent), at(25_000, walker, agent)];
    assert.deepEqual(rosterVerdict(samples, 1, 16_000), { reached: true, at: 1000 });
  });

  it('counts what the trace counts: neither agents nor last-known markers', () => {
    const samples = [at(0, walker, self, agent, resting), at(300, walker, agent, resting)];
    assert.deepEqual(rosterVerdict(samples, 1, 16_000), { reached: true, at: 1300 });
    assert.match(
      rosterTrace(samples, [], 1000),
      /^counted over time: 2 \(0 ms–0 ms\), 1 \(300 ms–300 ms\);/,
    );
  });

  it('fails once the page has passed the deadline without the count, and waits before that', () => {
    assert.deepEqual(rosterVerdict([at(0, walker, self), at(15_100, walker)], 1, 16_000), {
      reached: false,
    });
    assert.equal(rosterVerdict([at(0, walker, self), at(14_900, walker, self)], 1, 16_000), null);
    assert.equal(rosterVerdict([], 0, 16_000), null);
  });

  it('gives the page the same verdict from its own samples', () => {
    const samples = [at(0, walker, self), at(200, walker, agent)];
    const page = new Function('window', `return ${pageVerdict(1, 16_000)};`);
    assert.deepEqual(page({ __rosterSamples: samples }), { reached: true, at: 1200 });
    assert.equal(page({}), null);
  });
});

describe('the leases a check watches', () => {
  const request = (method, path) => ({ method: () => method, url: () => `https://h${path}` });
  const LEASE = '/api/homes/home/live/leases';

  it('keeps a lease from the moment it is asked, before any answer, and only lease requests', async () => {
    const context = new EventEmitter();
    const leases = watchLeases(context);
    const asked = request('POST', LEASE);
    context.emit('request', request('PUT', `${LEASE}/lease-0001`));
    context.emit('request', request('GET', '/api/homes/home/live/stream'));
    context.emit('request', asked);
    assert.equal(leases.length, 1);
    assert.equal(leases[0].at, undefined);
    context.emit('response', {
      request: () => asked,
      status: () => 201,
      json: async () => ({ entityIds: ['mine-000001'] }),
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(
      { status: leases[0].status, ids: leases[0].ids },
      { status: 201, ids: ['mine-000001'] },
    );
    const lost = request('POST', LEASE);
    context.emit('request', lost);
    context.emit('requestfailed', lost);
    assert.equal(leases[1].status, 'failed');
  });

  it('says a lease that was asked and never answered', () => {
    assert.match(
      rosterTrace([], [{ asked: 1300 }], 1000),
      /; own lease: asked at 300 ms, no answer$/,
    );
  });
});

describe('the trace of the other page', () => {
  it('tells a page that loaded its sharing but never asked for a lease', () => {
    const states = { share: 'starting', feed: 'open', chunks: ['live-layer', 'live-share'] };
    assert.equal(
      peerTrace(states, [], 1000),
      'the other page: share starting, feed open, live-share loaded; its leases: no lease',
    );
  });

  it('tells a page that does not share, and its earlier leases', () => {
    const states = { share: null, feed: 'connecting', chunks: [] };
    const leases = [{ asked: 400, at: 420, status: 201, ids: ['other-00001'] }];
    assert.equal(
      peerTrace(states, leases, 1000),
      'the other page: share none, feed connecting, live-share not loaded; ' +
        'its leases: other-00001 (201) at -580 ms',
    );
    assert.equal(peerTrace(null, [], 0), 'the other page: unreadable; its leases: no lease');
  });
});
