// @ts-check
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { unnamedViews } from '../goldens/check-named.mjs';
import {
  BRANCH,
  body,
  changedViews,
  firstShoots,
  main,
  passedShoots,
  shardOf,
} from './baseline-pr.mjs';

const REVISION = 'b'.repeat(40);
const URL = 'https://github.com/o/r/actions/runs/1';

/**
 * @param {{ said?: string, status?: number, open?: string, dirs?: string[], passed?: string[] | null, fail?: string, old?: Record<string, string> }} given
 */
function run({
  said = 'baseline /r/visual-baseline.json: chromium 1; changed: phone, steep\n',
  status = 0,
  open = '',
  dirs = ['/shots/a-shard-1-of-3/first', '/shots/a-shard-2-of-3/first'],
  passed = ['1-of-3', '2-of-3', '3-of-3'],
  fail = '',
  old = { phone: 'a'.repeat(64), default: 'e'.repeat(64) },
} = {}) {
  /** @type {string[][]} */
  const calls = [];
  /** @type {string[]} */
  const lines = [];
  /** @type {Record<string, string>} */
  const written = {};
  /** @type {unknown[]} */
  const plans = [];
  const code = main(['/shots', REVISION, URL], {
    run: (command, args) => {
      calls.push([command, ...args]);
      if (fail && [command, ...args].join(' ').startsWith(fail)) return { status: 1, stdout: '' };
      if (command.endsWith('visual-diff.sh')) return { status, stdout: said };
      if (args[0] === 'pr' && args[1] === 'list') return { status: 0, stdout: `${open}\n` };
      if (args[0] === 'pr' && args[1] === 'create')
        return { status: 0, stdout: 'https://github.com/o/r/pull/9\n' };
      return { status: 0, stdout: '' };
    },
    shoots: () => dirs,
    passed: () => passed,
    write: (name, text) => {
      written[name] = text;
      return `/tmp/${name}`;
    },
    old: () => old,
    plan: (plan) => plans.push(plan),
    out: (line) => lines.push(line),
    summary: () => {},
  });
  return {
    code,
    calls: calls.map((call) => call.join(' ')),
    lines: lines.join('\n'),
    written,
    plans,
  };
}

describe('baseline-pr.mjs', () => {
  it('sets the changed views on its branch and opens the pull request into develop', () => {
    const ran = run();
    assert.equal(ran.code, 0);
    assert.ok(
      ran.calls[0]?.endsWith(
        'visual-diff.sh baseline /shots/a-shard-1-of-3/first /shots/a-shard-2-of-3/first',
      ),
    );
    assert.ok(ran.calls.includes(`git switch -C ${BRANCH}`));
    assert.ok(ran.calls.includes(`git push --force origin HEAD:refs/heads/${BRANCH}`));
    assert.ok(
      ran.calls.includes(
        `gh pr create --base develop --head ${BRANCH} --title test(visual): the baseline from develop at bbbbbbb --body-file /tmp/body.md`,
      ),
    );
    assert.match(
      ran.lines,
      /2 view\(s\) changed: phone, steep; opened https:\/\/github.com\/o\/r\/pull\/9/,
    );
  });

  it('takes only the shoots of shards whose job passed, and none when the jobs cannot be listed', () => {
    const ran = run({ passed: ['2-of-3'] });
    assert.ok(ran.calls[0]?.endsWith('visual-diff.sh baseline /shots/a-shard-2-of-3/first'));
    assert.match(ran.lines, /::warning::\/shots\/a-shard-1-of-3\/first is left out/);
    assert.deepEqual(run({ passed: [] }).calls, []);
    const unlisted = run({ passed: null });
    assert.equal(unlisted.code, 1);
    assert.deepEqual(unlisted.calls, []);
  });

  it('reads the shard from the job name and from the shoot directory', () => {
    assert.equal(shardOf('environment-checks / staging-checks (visual-diff 2/3)'), '2-of-3');
    assert.equal(shardOf('environment-checks / staging-checks (mobile 2/3)'), null);
    assert.deepEqual(
      passedShoots(
        [
          '/s/visual-diff-x/visual-diff-x-shard-1-of-3/first',
          '/s/visual-diff-x-shard-3-of-3/first',
          '/s/other/first',
        ],
        ['1-of-3'],
      ),
      ['/s/visual-diff-x/visual-diff-x-shard-1-of-3/first'],
    );
  });

  it("names every changed view as the check job's goldens rule wants", () => {
    const text = body(['phone', 'orbit-180'], REVISION, URL);
    const baselineDiff =
      '+    "phone": "' + 'c'.repeat(64) + '",\n+    "orbit-180": "' + 'd'.repeat(64) + '",';
    assert.deepEqual(unnamedViews({ baselineDiff, body: text }), []);
    assert.match(text, new RegExp(`visual-diff-${REVISION}`));
  });

  it("hands the comment step the pull request, the changed views and develop's hashes of them", () => {
    assert.deepEqual(run().plans, [
      {
        number: '9',
        revision: REVISION,
        views: ['phone', 'steep'],
        old: { phone: 'a'.repeat(64) },
        dirs: ['/shots/a-shard-1-of-3/first', '/shots/a-shard-2-of-3/first'],
      },
    ]);
    assert.deepEqual(run({ fail: 'gh pr create' }).plans, []);
    assert.deepEqual(run({ said: 'baseline f: chromium 1; unchanged\n', open: '12' }).plans, []);
  });

  it('sets the hash of a pending view, with no picture before it', () => {
    const [plan] = run({ old: { phone: 'a'.repeat(64), steep: 'pending' } }).plans;
    assert.deepEqual(/** @type {{ views: string[], old: object }} */ (plan).views, [
      'phone',
      'steep',
    ]);
    assert.deepEqual(/** @type {{ old: object }} */ (plan).old, { phone: 'a'.repeat(64) });
  });

  it('updates the open pull request instead of opening another', () => {
    const ran = run({ open: '12' });
    assert.equal(ran.code, 0);
    assert.equal(/** @type {{ number: string }} */ (ran.plans[0]).number, '12');
    assert.ok(ran.calls.some((call) => call.startsWith('gh pr edit 12 --title')));
    assert.ok(!ran.calls.some((call) => call.startsWith('gh pr create')));
  });

  it('closes an open pull request once develop matches its views, and pushes nothing', () => {
    const said = 'baseline /r/visual-baseline.json: chromium 1; unchanged\n';
    const ran = run({ said, open: '12' });
    assert.equal(ran.code, 0);
    assert.ok(ran.calls.some((call) => call.startsWith('gh pr close 12')));
    assert.ok(!ran.calls.some((call) => call.startsWith('git ')));
    assert.equal(run({ said }).calls.filter((call) => call.startsWith('gh pr close')).length, 0);
  });

  it('does nothing without shoots, and fails when the baseline or git fails', () => {
    assert.deepEqual(run({ dirs: [] }).calls, []);
    assert.equal(run({ status: 1 }).code, 1);
    assert.equal(run({ said: 'something else' }).code, 1);
    const push = run({ fail: 'git push' });
    assert.equal(push.code, 1);
    assert.ok(!push.calls.some((call) => call.startsWith('gh pr create')));
  });

  it('reads the baseline command what changed', () => {
    assert.deepEqual(changedViews('baseline f: chromium 1; changed: a, b-c\n'), ['a', 'b-c']);
    assert.deepEqual(changedViews('baseline f: chromium 1; unchanged\n'), []);
    assert.equal(changedViews('nothing'), null);
  });

  it("finds each shard's first shoot that wrote a manifest, wherever the artifact put it", () => {
    const root = mkdtempSync(path.join(tmpdir(), 'baseline-pr-'));
    for (const [dir, manifest] of [
      ['visual-diff-x/visual-diff-x-shard-1-of-3/first', true],
      ['visual-diff-x/visual-diff-x-shard-1-of-3/second', true],
      ['visual-diff-x-shard-2-of-3/first', true],
      ['visual-diff-x-shard-3-of-3/first', false],
    ]) {
      mkdirSync(path.join(root, String(dir)), { recursive: true });
      if (manifest) writeFileSync(path.join(root, String(dir), 'manifest.json'), '{}');
    }
    assert.deepEqual(
      firstShoots(root).map((dir) => path.relative(root, dir)),
      ['visual-diff-x-shard-2-of-3/first', 'visual-diff-x/visual-diff-x-shard-1-of-3/first'],
    );
    assert.deepEqual(firstShoots(path.join(root, 'missing')), []);
  });
});
