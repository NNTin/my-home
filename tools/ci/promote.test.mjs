// @ts-check
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { main } from './promote.mjs';

const REVISION = 'a'.repeat(40);

/**
 * @param {{ held?: number, behind?: number, fetches?: number[], push?: number }} given
 */
function run({ held = 1, behind = 0, fetches = [0], push = 0 } = {}) {
  /** @type {string[][]} */
  const calls = [];
  /** @type {string[]} */
  const lines = [];
  let summary = '';
  const code = main([REVISION], {
    git: (args) => {
      calls.push(args);
      if (args.includes('fetch')) return { status: fetches.shift() ?? 0, stdout: '' };
      if (args[0] === 'merge-base')
        return { status: args[2] === REVISION ? held : behind, stdout: '' };
      if (args[0] === 'log') return { status: 0, stdout: 'bbbbbbb a hotfix\ncccccccc another\n' };
      if (args[0] === 'rev-list') return { status: 0, stdout: '3\n' };
      if (args[0] === 'push') return { status: push, stdout: '' };
      return { status: 2, stdout: '' };
    },
    out: (line) => lines.push(line),
    summary: (text) => {
      summary += text;
    },
  });
  const pushes = calls.filter((args) => args[0] === 'push');
  return { code, lines: lines.join('\n'), summary, pushes };
}

describe('promote.mjs', () => {
  it('fast-forwards main when main is an ancestor of the revision', () => {
    const ran = run();
    assert.equal(ran.code, 0);
    assert.deepEqual(ran.pushes, [['push', 'origin', `${REVISION}:refs/heads/main`]]);
    assert.match(ran.lines, /main fast-forwarded to aaaaaaa \(3 commit\(s\)\)/);
    assert.match(ran.summary, /fast-forwarded to `aaaaaaa`/);
  });

  it('pushes nothing when main holds the revision already', () => {
    const ran = run({ held: 0 });
    assert.equal(ran.code, 0);
    assert.deepEqual(ran.pushes, []);
    assert.match(ran.lines, /main holds aaaaaaa already/);
  });

  it('refuses, naming the commits, when main has diverged', () => {
    const ran = run({ behind: 1 });
    assert.equal(ran.code, 1);
    assert.deepEqual(ran.pushes, []);
    assert.match(
      ran.lines,
      /::error::main has commits that develop's aaaaaaa lacks.*bbbbbbb a hotfix; cccccccc another/,
    );
  });

  it('fetches once more after a failed fetch, and pushes nothing when both fail', () => {
    assert.equal(run({ fetches: [128, 0] }).code, 0);
    const ran = run({ fetches: [128, 128] });
    assert.equal(ran.code, 1);
    assert.deepEqual(ran.pushes, []);
    assert.match(ran.lines, /main could not be fetched/);
  });

  it('fails when git cannot compare or the push is refused', () => {
    assert.equal(run({ held: 128 }).code, 1);
    assert.equal(run({ behind: 128 }).pushes.length, 0);
    const refused = run({ push: 1 });
    assert.equal(refused.code, 1);
    assert.match(refused.lines, /the push of aaaaaaa to main failed/);
  });

  it('takes one full sha and nothing else', () => {
    const lines = [];
    const deps = {
      git: () => ({ status: 0, stdout: '' }),
      out: (/** @type {string} */ line) => lines.push(line),
      summary: () => {},
    };
    assert.equal(main([], deps), 2);
    assert.equal(main(['abc1234'], deps), 2);
    assert.equal(main([REVISION, 'extra'], deps), 2);
  });
});
