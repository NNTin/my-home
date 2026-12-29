import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pageVerdict, rosterTrace, rosterVerdict } from './live-roster-trace.mjs';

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
