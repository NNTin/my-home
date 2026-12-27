// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fetchArgs, main, refspecOf } from './fetch.mjs';

const script = fileURLToPath(new URL('./fetch.mjs', import.meta.url));
const sha = 'a'.repeat(40);

/** @param {Array<'fetched' | 'failed' | 'stalled'>} outcomes @param {boolean} [shallow] */
const fake = (outcomes, shallow = true) => {
  /** @type {{ calls: string[][], seconds: number[], pauses: number[], lines: string[] }} */
  const seen = { calls: [], seconds: [], pauses: [], lines: [] };
  const deps = {
    shallow: () => shallow,
    git: async (/** @type {string[]} */ args, /** @type {number} */ seconds) => {
      seen.calls.push(args);
      seen.seconds.push(seconds);
      return outcomes.shift() ?? 'failed';
    },
    sleep: async (/** @type {number} */ seconds) => {
      seen.pauses.push(seconds);
    },
    out: (/** @type {string} */ line) => {
      seen.lines.push(line);
    },
  };
  return { deps, seen };
};

describe('the fetch of what a job needs', () => {
  it('fetches a sha as itself and a branch into its remote-tracking ref', () => {
    assert.equal(refspecOf(sha), sha);
    assert.equal(refspecOf('main'), '+refs/heads/main:refs/remotes/origin/main');
    assert.throws(() => refspecOf('--upload-pack=x'), /not a commit sha/);
    assert.throws(() => refspecOf('a b'), /not a commit sha/);
  });

  it('unshallows only a shallow checkout, without contents or tags, skipping empty and repeated revisions', () => {
    assert.deepEqual(fetchArgs([sha, '', 'main', sha], true), [
      'fetch',
      '--no-tags',
      '--filter=blob:none',
      '--unshallow',
      'origin',
      sha,
      '+refs/heads/main:refs/remotes/origin/main',
    ]);
    assert.deepEqual(fetchArgs([sha], false), [
      'fetch',
      '--no-tags',
      '--filter=blob:none',
      'origin',
      sha,
    ]);
  });

  it('stops after the first attempt that fetched', async () => {
    const { deps, seen } = fake(['fetched']);
    assert.equal(await main([sha, 'main'], {}, deps), 0);
    assert.equal(seen.calls.length, 1);
    assert.deepEqual(seen.seconds, [60]);
    assert.deepEqual(seen.pauses, []);
  });

  it('tries a stalled or failed fetch again, with a pause, and gives up after the attempts', async () => {
    const retried = fake(['stalled', 'failed', 'fetched']);
    assert.equal(await main([sha], {}, retried.deps), 0);
    assert.equal(retried.seen.calls.length, 3);
    assert.deepEqual(retried.seen.pauses, [5, 5]);
    assert.ok(retried.seen.lines.some((line) => line.includes('stalled for 60 s')));

    const failed = fake(['stalled', 'stalled'], false);
    const env = { FETCH_ATTEMPTS: '2', FETCH_SECONDS: '20', FETCH_PAUSE_SECONDS: '1' };
    assert.equal(await main([sha], env, failed.deps), 1);
    assert.deepEqual(failed.seen.seconds, [20, 20]);
    assert.deepEqual(failed.seen.pauses, [1]);
    assert.ok(failed.seen.calls.every((args) => !args.includes('--unshallow')));
    assert.equal(failed.seen.lines.at(-1), 'no fetch in 2 attempts');
  });

  it('fetches nothing for only empty revisions and refuses a wrong one or a wrong limit', async () => {
    const empty = fake([]);
    assert.equal(await main(['', ''], {}, empty.deps), 0);
    assert.equal(empty.seen.calls.length, 0);
    assert.equal(await main(['a;b'], {}, fake([]).deps), 2);
    assert.equal(await main([sha], { FETCH_SECONDS: 'soon' }, fake([]).deps), 2);
  });
});

describe('fetch.mjs on a repository', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ci-fetch-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  /** @param {string} cwd @param {...string} args */
  const git = (cwd, ...args) => {
    const ran = spawnSync('git', ['-c', 'protocol.file.allow=always', ...args], {
      cwd,
      encoding: 'utf8',
    });
    assert.equal(ran.status, 0, ran.stderr);
    return ran.stdout.trim();
  };
  const source = path.join(dir, 'source');
  const origin = path.join(dir, 'origin.git');
  spawnSync('git', ['init', '-q', '-b', 'main', source]);
  git(source, 'config', 'user.email', 'ci@example.com');
  git(source, 'config', 'user.name', 'ci');
  for (const n of [1, 2, 3]) {
    writeFileSync(path.join(source, 'file.txt'), `version ${n}\n`);
    git(source, 'add', 'file.txt');
    git(source, 'commit', '-q', '-m', `commit ${n}`);
  }
  const first = git(source, 'rev-list', '--max-parents=0', 'HEAD');
  git(dir, 'clone', '-q', '--bare', source, origin);
  git(origin, 'config', 'uploadpack.allowFilter', 'true');
  git(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  /** @param {string} name */
  const shallowClone = (name) => {
    const clone = path.join(dir, name);
    git(dir, 'clone', '-q', '--depth', '1', '--no-local', `file://${origin}`, clone);
    return clone;
  };
  /** @param {string} cwd @param {string[]} args @param {NodeJS.ProcessEnv} [env] */
  const run = (cwd, args, env = {}) =>
    spawnSync('node', [script, ...args], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'protocol.file.allow',
        GIT_CONFIG_VALUE_0: 'always',
        ...env,
      },
    });

  it('unshallows the history a merge-base and a diff need, and reads a file of an old commit', () => {
    const clone = shallowClone('clone');
    const ran = run(clone, [first, 'main']);
    assert.equal(ran.status, 0, ran.stdout + ran.stderr);
    assert.equal(git(clone, 'rev-parse', '--is-shallow-repository'), 'false');
    assert.equal(git(clone, 'merge-base', first, 'origin/main'), first);
    assert.equal(git(clone, 'diff', '--name-only', first, 'origin/main'), 'file.txt');
    assert.equal(git(clone, 'show', `${first}:file.txt`), 'version 1');
  });

  it('stops a stalled fetch and tries again', () => {
    const clone = shallowClone('stalling');
    git(clone, 'config', 'remote.origin.uploadpack', 'sleep 30; git-upload-pack');
    const started = Date.now();
    const ran = run(clone, [first], {
      FETCH_ATTEMPTS: '2',
      FETCH_SECONDS: '1',
      FETCH_PAUSE_SECONDS: '0',
    });
    assert.equal(ran.status, 1, ran.stdout + ran.stderr);
    assert.match(ran.stdout, /attempt 2 of 2/);
    assert.match(ran.stdout, /stalled for 1 s/);
    assert.ok(Date.now() - started < 20_000);
  });
});
