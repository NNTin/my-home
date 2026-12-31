// @ts-check
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { main, waitLive, WAIT_MS } from './benchmark-edge.mjs';

/** @param {(unknown | Error)[]} answers */
function fake(answers) {
  let clock = 0;
  /** @type {string[]} */
  const asked = [];
  return {
    asked,
    deps: {
      live: async (/** @type {string} */ url) => {
        asked.push(url);
        const answer = answers.length > 1 ? answers.shift() : answers[0];
        if (answer instanceof Error) throw answer;
        return answer;
      },
      now: () => clock,
      sleep: async (/** @type {number} */ ms) => {
        clock += ms;
      },
    },
  };
}

describe('the edge stand-in of a benchmark', () => {
  it('waits until the stand-in answers with the commit it should run', async () => {
    const { asked, deps } = fake([new Error('refused'), new Error('refused'), { commit: 'abc' }]);
    assert.deepEqual(await waitLive({ port: '8082', revision: 'abc' }, deps), {
      ok: true,
      message: 'the cluster behind 8082 runs abc',
    });
    assert.deepEqual(asked, Array(3).fill('http://127.0.0.1:8082/api/health/live'));
  });

  it('refuses a cluster that runs another commit', async () => {
    const { deps } = fake([{ commit: 'def' }]);
    assert.deepEqual(await waitLive({ port: '8081', revision: 'abc' }, deps), {
      ok: false,
      message: 'the cluster behind 8081 runs def, not abc',
    });
  });

  it('gives up after a minute without an answer', async () => {
    const { asked, deps } = fake([new Error('refused')]);
    const result = await waitLive({ port: '8081', revision: 'abc' }, deps);
    assert.equal(result.ok, false);
    assert.equal(result.message, 'the stand-in on 8081 did not answer within 60 s');
    assert.equal(asked.length, WAIT_MS / 1000 + 1);
  });

  it('refuses to start without its settings', async () => {
    assert.equal(await main({ EDGE_UPSTREAM: 'http://127.0.0.1:30080', EDGE_PORT: '8081' }), 2);
  });
});
