// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main, passes } from './chart-push.mjs';

const script = fileURLToPath(new URL('./chart-push.mjs', import.meta.url));
const chartRelease = fileURLToPath(
  new URL('../../.claude/skills/my-home-environments/scripts/chart-release.sh', import.meta.url),
);
const digest = 'sha256:51c71a2e5d00de2ef202e1b87f3b30902f4bdacbbe74b9d42a81cccd0fb99ebf';
const pushed = `Pushed: ghcr.io/nntin/charts/my-home:0.1.0-staging.595\nDigest: ${digest}\n`;
const tagNotFound =
  'Error: failed to perform "Tag" on destination: sha256:8325d682a1b0c3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8: not found\n';
const args = ['release/my-home-0.1.0-staging.595.tgz', 'oci://ghcr.io/nntin/charts'];

/** @param {Array<{ code: number, output: string }>} answers */
const fake = (answers) => {
  /** @type {{ calls: string[][], pauses: number[], out: string, err: string }} */
  const seen = { calls: [], pauses: [], out: '', err: '' };
  const deps = {
    helm: async (/** @type {string[]} */ helmArgs) => {
      seen.calls.push(helmArgs);
      return answers.shift() ?? { code: 1, output: tagNotFound };
    },
    sleep: async (/** @type {number} */ seconds) => {
      seen.pauses.push(seconds);
    },
    out: (/** @type {string} */ text) => {
      seen.out += text;
    },
    err: (/** @type {string} */ text) => {
      seen.err += text;
    },
  };
  return { deps, seen };
};

describe('the push of a chart', () => {
  it('tries a Tag that GHCR has not found again and prints the push that succeeded', async () => {
    const { deps, seen } = fake([
      { code: 1, output: tagNotFound },
      { code: 0, output: pushed },
    ]);
    assert.equal(await main(args, {}, deps), 0);
    assert.deepEqual(seen.calls, [
      ['push', ...args],
      ['push', ...args],
    ]);
    assert.deepEqual(seen.pauses, [5]);
    assert.equal(seen.out, pushed);
    assert.match(seen.err, /failed to perform "Tag"/);
  });

  it('waits twice as long before each later attempt and fails with the last error', async () => {
    const { deps, seen } = fake([
      { code: 1, output: 'Error: unexpected status code 503 Service Unavailable\n' },
      { code: 1, output: 'Error: unexpected EOF\n' },
      { code: 1, output: tagNotFound },
    ]);
    assert.equal(await main(args, { CHART_PUSH_ATTEMPTS: '3' }, deps), 1);
    assert.equal(seen.calls.length, 3);
    assert.deepEqual(seen.pauses, [5, 10]);
    assert.equal(seen.out, '');
    assert.match(
      seen.err,
      /::error::helm push failed in 3 attempts, the last with: Error: failed to perform "Tag"/,
    );
  });

  it('does not try a refusal or a missing chart again', async () => {
    for (const output of [
      'Error: unexpected status from POST request: 403 Forbidden\n',
      'Error: unauthorized: authentication required\n',
      'Error: stat release/my-home.tgz: no such file or directory\n',
    ]) {
      const { deps, seen } = fake([{ code: 1, output }]);
      assert.equal(await main(args, {}, deps), 1);
      assert.equal(seen.calls.length, 1, output);
      assert.match(seen.err, /does not pass on its own/);
    }
  });

  it('knows the errors that pass on their own', () => {
    assert.ok(passes(tagNotFound));
    assert.ok(passes('Error: 429 Too Many Requests'));
    assert.ok(passes('Error: read tcp: connection reset by peer'));
    assert.ok(!passes('Error: denied: permission_denied: write_package'));
    assert.ok(!passes('Error: chart is invalid'));
  });

  it('needs a chart and an oci:// destination', async () => {
    assert.equal(await main([], {}, fake([]).deps), 2);
    assert.equal(await main(['chart.tgz', 'ghcr.io/nntin/charts'], {}, fake([]).deps), 2);
    assert.equal(await main(args, { CHART_PUSH_ATTEMPTS: 'x' }, fake([]).deps), 2);
  });
});

describe('chart-push.mjs with a helm that fails before it pushes, through chart-release.sh', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'chart-push-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, 'bin');
  /** @param {number} failures */
  const helmFailing = (failures) => {
    rmSync(bin, { recursive: true, force: true });
    mkdirSync(bin, { recursive: true });
    const count = path.join(dir, 'count');
    writeFileSync(count, '0');
    const helm = path.join(bin, 'helm');
    writeFileSync(
      helm,
      [
        '#!/usr/bin/env bash',
        `n=$(($(cat '${count}') + 1)); echo "$n" > '${count}'`,
        `if [ "$n" -le ${failures} ]; then printf '%s' '${tagNotFound}' >&2; exit 1; fi`,
        `printf '%s' '${pushed}'`,
        '',
      ].join('\n'),
    );
    chmodSync(helm, 0o755);
  };
  const push = () =>
    spawnSync('node', [script, ...args], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CHART_PUSH_PAUSE_SECONDS: '0' },
    });

  it('a first failing push followed by a success yields the release', () => {
    helmFailing(1);
    const ran = push();
    assert.equal(ran.status, 0, ran.stderr);
    assert.equal(ran.stdout, pushed);
    const release = spawnSync(chartRelease, ['0.1.0-staging.595'], {
      input: ran.stdout,
      encoding: 'utf8',
    });
    assert.equal(release.status, 0, release.stderr + release.stdout);
    assert.equal(release.stdout, '0.1.0-staging.595+51c71a2e5d00\n');
  });

  it('a push that keeps failing exits non-zero with the last error and prints no digest', () => {
    helmFailing(99);
    const ran = push();
    assert.equal(ran.status, 1);
    assert.equal(ran.stdout, '');
    assert.match(
      ran.stderr,
      /::error::helm push failed in 4 attempts, the last with: Error: failed to perform "Tag"/,
    );
  });
});
