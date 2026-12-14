// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main, runState, startedRun } from './nightly-on-nuc.mjs';

/** @param {number} id */
const URL_OF = (id) => `https://github.com/o/r/actions/runs/${id}`;
const START = Date.parse('2026-12-15T01:30:00Z');

/**
 * @param {{ dispatch?: number, lists?: string[], views?: string[], env?: Record<string, string>, args?: string[] }} given
 */
async function night({ dispatch = 0, lists = [], views = [], env = {}, args = [] }) {
  /** @type {string[]} */
  const asked = [];
  /** @type {string[]} */
  const out = [];
  /** @type {string[]} */
  const err = [];
  let clock = START;
  let list = 0;
  let view = 0;
  const code = await main(args, env, {
    gh: (a) => {
      asked.push(a.slice(0, 2).join(' '));
      if (a[0] === 'workflow') return { status: dispatch, stdout: '' };
      if (a[1] === 'list')
        return { status: 0, stdout: lists[Math.min(list++, lists.length - 1)] ?? '[]' };
      return { status: 0, stdout: views[Math.min(view++, views.length - 1)] ?? '' };
    },
    now: () => clock,
    sleep: async (seconds) => {
      clock += seconds * 1000;
    },
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  });
  return { code, out, err, asked, minutes: (clock - START) / 60_000 };
}

/** @param {...[number, string]} runs */
const listed = (...runs) =>
  JSON.stringify(runs.map(([id, at]) => ({ databaseId: id, createdAt: at, url: URL_OF(id) })));
/** @param {string} status @param {string} [conclusion] */
const state = (status, conclusion = '') => JSON.stringify({ status, conclusion });

describe('the run the dispatch started', () => {
  it('is the first run created since the dispatch, a minute of clock skew allowed', () => {
    const runs = listed(
      [1, '2026-12-14T21:46:08Z'],
      [3, '2026-12-15T01:30:20Z'],
      [2, '2026-12-15T01:29:30Z'],
    );
    assert.deepEqual(startedRun(runs, START), { id: 2, url: URL_OF(2) });
  });

  it('is none before the run shows up, or in an answer that is no list of runs', () => {
    assert.equal(startedRun(listed([1, '2026-12-14T21:46:08Z']), START), undefined);
    for (const text of ['', 'not json', '{}', '[{"databaseId":"9"}]'])
      assert.equal(startedRun(text, START), undefined, text);
  });

  it('is over only when GitHub says completed', () => {
    assert.deepEqual(runState(state('in_progress')), { done: false, conclusion: 'none' });
    assert.deepEqual(runState(state('completed', 'failure')), {
      done: true,
      conclusion: 'failure',
    });
    assert.equal(runState('oops'), undefined);
  });
});

describe('a night run from the NUC', () => {
  it('dispatches, finds its run, holds until the run ends, and says the result in one line', async () => {
    const { code, out, asked } = await night({
      lists: ['[]', listed([7, '2026-12-15T01:30:04Z'])],
      views: [state('queued'), state('in_progress'), state('completed', 'success')],
    });
    assert.equal(code, 0);
    assert.deepEqual(out, [`nightly started ${URL_OF(7)}`, `nightly success ${URL_OF(7)}`]);
    assert.deepEqual(asked, [
      'workflow run',
      'run list',
      'run list',
      'run view',
      'run view',
      'run view',
    ]);
  });

  it('exits 1 on a red night, naming it', async () => {
    const { code, out } = await night({
      lists: [listed([8, '2026-12-15T01:30:04Z'])],
      views: [state('completed', 'failure')],
    });
    assert.equal(code, 1);
    assert.equal(out.at(-1), `nightly failure ${URL_OF(8)}`);
  });

  it('gives up after NIGHTLY_MOST_MINUTES, and still names the run', async () => {
    const { code, out, minutes } = await night({
      env: { NIGHTLY_MOST_MINUTES: '30', NIGHTLY_POLL_SECONDS: '60' },
      lists: [listed([9, '2026-12-15T01:30:04Z'])],
      views: [state('in_progress')],
    });
    assert.equal(code, 1);
    assert.equal(out.at(-1), `nightly unfinished ${URL_OF(9)}`);
    assert.ok(minutes >= 30 && minutes < 32, String(minutes));
  });

  it('exits 3 when the dispatch fails or no run shows up', async () => {
    const refused = await night({ dispatch: 1 });
    assert.equal(refused.code, 3);
    assert.match(refused.err.join('\n'), /could not be dispatched/);
    const lost = await night({ lists: ['[]'] });
    assert.equal(lost.code, 3);
    assert.match(lost.err.join('\n'), /no run of it showed up within 120 s/);
  });

  it('answers --help and refuses arguments', async () => {
    const help = await night({ args: ['--help'] });
    assert.equal(help.code, 0);
    assert.match(help.out.join('\n'), /^nightly-on-nuc\.sh/);
    assert.equal((await night({ args: ['now'] })).code, 2);
  });

  it('runs inside the heavy-job slot from its shell entry', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const result = spawnSync('bash', [path.join(here, 'nightly-on-nuc.sh'), '--help'], {
      encoding: 'utf8',
      env: { ...process.env, AO_HEAVY: 'env' },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /inside the shared heavy-job slot \(ao-heavy\)/);
  });
});
