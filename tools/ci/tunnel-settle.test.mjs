// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { AGE, flickered, main, MOST, QUIET, settled, tally } from './tunnel-settle.mjs';

const CONNECTED = 1000;

/**
 * @param {(age: number) => number} answer
 * @param {{ start?: number, args?: string[], env?: Record<string, string> }} [options]
 */
async function settle(answer, { start = CONNECTED + 90, args, env = {} } = {}) {
  let clock = start;
  /** @type {string[]} */
  const out = [];
  /** @type {string[]} */
  const err = [];
  let polls = 0;
  const code = await main(args ?? ['home-pr-1-1.example', String(CONNECTED)], env, {
    status: async () => {
      polls += 1;
      return answer(clock - CONNECTED);
    },
    now: () => clock,
    sleep: async (seconds) => {
      clock += seconds;
    },
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  });
  return { code, out: out.join('\n'), err: err.join('\n'), polls, age: clock - CONNECTED };
}

describe('tunnel-settle', () => {
  it('waits until the tunnel is old enough when it answers 502 throughout', async () => {
    const quiet = await settle(() => 502);
    assert.equal(quiet.code, 0);
    assert.equal(quiet.age, AGE);
    assert.equal(quiet.polls, 46);
    assert.match(quiet.out, /^time {2}preview\/tunnel-settle 90 s$/m);
    assert.match(quiet.out, /^tunnel {2}180 s old; its answers while it settled: 502 × 46$/m);
    assert.doesNotMatch(quiet.out, /last 530|::warning::/);
  });

  it('waits on while the tunnel still answers 530, until it has been quiet for a while', async () => {
    const late = await settle((age) => (age === 170 ? 530 : 502));
    assert.equal(late.age, 170 + QUIET);
    assert.match(late.out, /502 × 55, 530 × 1/);
    assert.match(late.out, /^tunnel {2}the last 530 or request without an answer came at 170 s$/m);
    const unanswered = await settle((age) => (age === 176 ? 0 : 502));
    assert.equal(unanswered.age, 176 + QUIET);
    assert.match(unanswered.out, /no answer × 1/);
  });

  it('outlasts what run 52153754545 met: 530s from 64 s until 190 s after cloudflared registered', async () => {
    const run = await settle((age) => (age >= 64 && age <= 190 ? 530 : 502), {
      start: CONNECTED + 2,
    });
    assert.equal(run.code, 0);
    assert.equal(run.age, 190 + QUIET);
  });

  it('returns at once when the tunnel is old and quiet already', async () => {
    const old = await settle(() => 502, { start: CONNECTED + 600 });
    assert.equal(old.polls, 1);
    assert.match(old.out, /^time {2}preview\/tunnel-settle 0 s$/m);
  });

  it('stops waiting at its most, with a warning, so the checks still run', async () => {
    const flaky = await settle(() => 530);
    assert.equal(flaky.code, 0);
    assert.equal(flaky.age, MOST);
    assert.match(
      flaky.out,
      /^::warning::the tunnel still had a 530 or no answer at 420 s, after 420 s: the checks start into it$/m,
    );
  });

  it('refuses a call without a host and a time it connected', async () => {
    for (const args of [[], ['home'], ['home', 'soon'], ['home', '0'], ['', '1000']]) {
      const refused = await settle(() => 502, { args });
      assert.equal(refused.code, 2, JSON.stringify(args));
      assert.match(refused.err, /^tunnel-settle\.sh <host>/);
    }
  });

  it('counts a 530 and a request without an answer as the tunnel flickering, and nothing else', () => {
    assert.deepEqual([530, 0, 502, 200, 302, 404].map(flickered), [
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
    assert.equal(settled({ age: 179, lastFlicker: null, quiet: 30, least: 180 }), false);
    assert.equal(settled({ age: 200, lastFlicker: 171, quiet: 30, least: 180 }), false);
    assert.equal(settled({ age: 201, lastFlicker: 171, quiet: 30, least: 180 }), true);
    assert.equal(tally(new Map()), 'none');
  });

  it('is started by its launcher, which keeps the path the workflow names', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const ran = spawnSync('bash', [path.join(here, 'tunnel-settle.sh'), '--help'], {
      encoding: 'utf8',
    });
    assert.equal(ran.status, 0);
    assert.match(ran.stdout, /^tunnel-settle\.sh <host>/);
  });

  it('connects the tunnel before the cluster comes up, and starts the stand-in only once it settled', () => {
    const workflow = readFileSync(
      fileURLToPath(new URL('../../.github/workflows/environment-checks.yml', import.meta.url)),
      'utf8',
    );
    const job = workflow.split('\n  preview:\n')[1]?.split(/\n {2}\S/)[0] ?? '';
    const at = (/** @type {RegExp} */ pattern) => {
      const found = job.search(pattern);
      assert.ok(found >= 0, String(pattern));
      return found;
    };
    const connects = at(/cloudflared tunnel --no-autoupdate/);
    const connectedAt = at(/date \+%s > tunnel-connected/);
    const clusterUp = at(/run: tools\/ci\/preview-up\.sh/);
    const settles = at(
      /tools\/ci\/tunnel-settle\.sh "\$PREVIEW_HOST" "\$\(cat tunnel-connected\)"/,
    );
    const standIn = at(/nohup node tools\/ci\/edge-stand-in\.mjs/);
    const answers = at(
      /tools\/ci\/preview-wait\.sh "\$PREVIEW_HOST" "\$REVISION" "\$PREVIEW_RELEASE"/,
    );
    assert.ok(connects < connectedAt && connectedAt < clusterUp, 'connected before the cluster');
    const settleStep =
      job.split('\n      - ').find((step) => step.includes('tunnel-settle.sh')) ?? '';
    assert.match(settleStep, /^ {8}if: steps\.token\.outputs\.present == 'true'$/m);
    assert.ok(
      clusterUp < settles && settles < standIn && standIn < answers,
      'settled before the stand-in',
    );
  });
});
