// @ts-check
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BASELINE, BRANCH } from './baseline-pr.mjs';
import {
  HOLD,
  MARKER,
  REQUIRED,
  baselineOf,
  greenness,
  holdComment,
  main,
  refusals,
  revisionOf,
} from './baseline-merge.mjs';

const REPO = 'o/r';
const SLUG = 'app';
const BOT = 'app[bot]';
const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const REVISION = 'c'.repeat(40);
const LAST = 'd'.repeat(40);

const file = (/** @type {Record<string, string>} */ views, browser = 'chromium 1') =>
  JSON.stringify({ browser, views }, null, 2);
const OLD = file({ phone: '1'.repeat(64), steep: '2'.repeat(64) });
const NEW = file({ phone: '3'.repeat(64), steep: '2'.repeat(64) });
const base64 = (/** @type {string} */ text) => Buffer.from(text).toString('base64');

const pull = (over = {}) => ({
  number: 9,
  title: 'test(visual): the baseline from develop at ccccccc',
  body: `artifact \`visual-diff-${REVISION}\``,
  user: { login: BOT, type: 'Bot' },
  head: { sha: HEAD, ref: BRANCH, repo: { full_name: REPO } },
  base: { ref: 'develop', sha: BASE },
  labels: [],
  ...over,
});

const green = () => ({
  check_runs: [...REQUIRED, 'changes', 'mutation-plan'].map((name) => ({
    name,
    status: 'completed',
    conclusion: 'success',
  })),
});

/**
 * @param {{ pulls?: unknown, files?: unknown, commits?: unknown, after?: string, checks?: unknown, ahead?: number, comments?: unknown[], args?: string[], fail?: string }} given
 */
function run({
  pulls = [pull()],
  files = [{ filename: BASELINE, status: 'modified', additions: 1, deletions: 1 }],
  commits = [{ author: { login: BOT } }],
  after = NEW,
  checks = green(),
  ahead = 3,
  comments = [],
  args = [HEAD],
  fail = '',
} = {}) {
  /** @type {string[]} */
  const calls = [];
  /** @type {string[]} */
  const lines = [];
  const answers = /** @type {[RegExp, unknown][]} */ ([
    [/\/pulls\?state=open/, pulls],
    [/\/pulls\/9\/commits/, commits],
    [/\/pulls\/9\/files/, files],
    [new RegExp(`contents/.*\\?ref=${BASE}$`), { content: base64(OLD) }],
    [new RegExp(`contents/.*\\?ref=${HEAD}$`), { content: base64(after) }],
    [/check-runs/, checks],
    [/\/commits\?sha=/, [{ sha: LAST }]],
    [/\/compare\//, { ahead_by: ahead, status: ahead ? 'ahead' : 'identical' }],
    [/\/issues\/9\/comments/, comments],
  ]);
  const code = main(args, {
    api: (path) => answers.find(([pattern]) => pattern.test(path))?.[1] ?? null,
    gh: (call) => {
      calls.push(call.join(' '));
      return { status: fail && call.join(' ').startsWith(fail) ? 1 : 0, stdout: '' };
    },
    env: { SLUG, GITHUB_REPOSITORY: REPO },
    out: (line) => lines.push(line),
    summary: () => {},
  });
  return { code, calls, lines: lines.join('\n') };
}

describe('baseline-merge.mjs', () => {
  it('merges the App’s baseline at its head when its checks passed and develop moved on', () => {
    const ran = run();
    assert.equal(ran.code, 0);
    assert.deepEqual(ran.calls, [`pr merge 9 --squash --match-head-commit ${HEAD}`]);
    assert.match(ran.lines, /merged #9 at aaaaaaa: 3 commit\(s\) of develop after ddddddd/);
  });

  it('merges by hand without a head sha, and changes nothing in a dry run', () => {
    assert.equal(run({ args: [] }).calls.length, 1);
    const dry = run({ args: ['--dry-run'] });
    assert.equal(dry.code, 0);
    assert.deepEqual(dry.calls, []);
    assert.match(dry.lines, /dry run: would merge #9/);
  });

  it('removes its hold label before it merges', () => {
    const ran = run({ pulls: [pull({ labels: [{ name: HOLD }] })] });
    assert.deepEqual(ran.calls, [
      `pr edit 9 --remove-label ${HOLD}`,
      `pr merge 9 --squash --match-head-commit ${HEAD}`,
    ]);
  });

  it('does nothing without an open pull request, or when its head moved on', () => {
    assert.deepEqual(run({ pulls: [] }), {
      code: 0,
      calls: [],
      lines: `no open pull request from ${BRANCH}: nothing to merge`,
    });
    const moved = run({ args: ['e'.repeat(40)] });
    assert.equal(moved.code, 0);
    assert.deepEqual(moved.calls, []);
    assert.match(moved.lines, /the run of its new head decides/);
  });

  it('waits for a check still running and merges nothing over a failed one', () => {
    const checks = green();
    checks.check_runs[0] = { name: 'check', status: 'in_progress', conclusion: '' };
    checks.check_runs[1] = { name: 'docker', status: 'completed', conclusion: 'failure' };
    const ran = run({ checks });
    assert.equal(ran.code, 0);
    assert.deepEqual(ran.calls, []);
    assert.match(ran.lines, /not green yet: check runs, docker \(failure\)/);
  });

  it('fails without a passed required check', () => {
    const checks = green();
    checks.check_runs = checks.check_runs.filter((check) => check.name !== 'mutation-result');
    const ran = run({ checks });
    assert.equal(ran.code, 1);
    assert.deepEqual(ran.calls, []);
    assert.match(ran.lines, /lacks a passed mutation-result/);
  });

  it('holds a flapping baseline: labels it and comments once per head', () => {
    const ran = run({ ahead: 0 });
    assert.equal(ran.code, 0);
    assert.equal(ran.calls[0]?.startsWith(`label create ${HOLD} --force`), true);
    assert.equal(ran.calls[1], `pr edit 9 --add-label ${HOLD}`);
    assert.match(ran.calls[2] ?? '', new RegExp(`^pr comment 9 --body Not merged: nothing landed`));
    assert.ok(!ran.calls.some((call) => call.startsWith('pr merge')));
    const again = run({
      ahead: 0,
      pulls: [pull({ labels: [{ name: HOLD }] })],
      comments: [{ body: holdComment(HEAD, LAST, REVISION) }],
    });
    assert.deepEqual(again.calls, []);
    assert.equal(again.code, 0);
  });

  it('fails when holding fails', () => {
    assert.equal(run({ ahead: 0, fail: 'pr edit' }).code, 1);
    assert.equal(run({ ahead: 0, fail: 'pr comment' }).code, 1);
  });

  it('fails and merges nothing when the pull request is not the App’s baseline alone', () => {
    for (const given of [
      { pulls: [pull({ user: { login: 'someone', type: 'User' } })] },
      { commits: [{ author: { login: BOT } }, { author: { login: 'someone' } }] },
      {
        files: [
          { filename: '.github/workflows/pr.yml', status: 'modified', additions: 1, deletions: 1 },
        ],
      },
      { after: '{"views":{}}' },
      { pulls: [pull({ body: 'no artifact' })] },
    ]) {
      const ran = run(given);
      assert.equal(ran.code, 1, JSON.stringify(given));
      assert.deepEqual(ran.calls, []);
      assert.match(ran.lines, /::error::#9 is not merged: /);
    }
  });

  it('fails when a read fails', () => {
    assert.equal(run({ pulls: null }).code, 1);
    assert.equal(run({ files: null }).code, 1);
    assert.equal(run({ checks: null }).code, 1);
  });

  it('takes one optional full sha and needs the App and the repository', () => {
    assert.equal(run({ args: ['abc'] }).code, 2);
    assert.equal(run({ args: [HEAD, HEAD] }).code, 2);
    const ran = main([], {
      api: () => [],
      gh: () => ({ status: 0, stdout: '' }),
      env: { GITHUB_REPOSITORY: REPO },
      out: () => {},
      summary: () => {},
    });
    assert.equal(ran, 2);
  });
});

describe('refusals', () => {
  const ONE = { filename: BASELINE, status: 'modified', additions: 1, deletions: 1 };
  const given = {
    pull: pull(),
    slug: SLUG,
    repo: REPO,
    commits: [{ author: { login: BOT } }],
    files: [{ filename: BASELINE, status: 'modified', additions: 1, deletions: 1 }],
    before: OLD,
    after: NEW,
  };

  it('has none for the App’s baseline', () => {
    assert.deepEqual(refusals(given), []);
  });

  it('names each reason', () => {
    const why = refusals({
      ...given,
      pull: pull({
        user: { login: BOT, type: 'User' },
        head: { sha: HEAD, ref: 'feat/x', repo: { full_name: 'fork/r' } },
        base: { ref: 'main', sha: BASE },
      }),
      commits: [],
      files: [
        { filename: BASELINE, status: 'modified', additions: 1, deletions: 1 },
        { filename: 'secrets.txt', status: 'added', additions: 1, deletions: 0 },
      ],
    });
    assert.deepEqual(why, [
      `it is opened by ${BOT} (User), not the App ${BOT}`,
      `its branch is feat/x, not ${BRANCH}`,
      'its branch is not in o/r',
      'it goes into main, not develop',
      `none of its commits are not authored by ${BOT}`,
      `it changes ${BASELINE}, secrets.txt, not ${BASELINE} alone`,
    ]);
  });

  it('allows one line per view and the browser line each way, no more', () => {
    assert.deepEqual(refusals({ ...given, files: [{ ...ONE, additions: 3, deletions: 3 }] }), []);
    assert.deepEqual(refusals({ ...given, files: [{ ...ONE, additions: 4, deletions: 1 }] }), [
      'it adds 4 and removes 1 lines, more than one per view and the browser',
    ]);
  });
});

describe('baselineOf', () => {
  it('reads browser and views', () => {
    assert.deepEqual(baselineOf(NEW), { browser: 'chromium 1', views: JSON.parse(NEW).views });
  });

  it('says what is wrong', () => {
    assert.equal(baselineOf('{'), 'is no JSON');
    assert.equal(baselineOf('[]'), 'is no object');
    assert.equal(
      baselineOf('{"views":{},"browser":"chromium 1","x":1}'),
      'holds browser,views,x, not browser and views',
    );
    assert.equal(
      baselineOf('{"views":{},"browser":"firefox 1"}'),
      'names the browser "firefox 1", not "chromium <version>"',
    );
    assert.equal(baselineOf('{"views":{},"browser":"chromium 1"}'), 'has no views');
    assert.equal(
      baselineOf(file({ Phone: '1'.repeat(64) })),
      'has the view "Phone" without a sha256',
    );
    assert.equal(baselineOf(file({ phone: 'x' })), 'has the view "phone" without a sha256');
  });
});

describe('greenness', () => {
  it('passes skipped and neutral runs, and names the required ones that did not succeed', () => {
    const runs = [
      { name: 'check', status: 'completed', conclusion: 'success' },
      { name: 'mutation (x)', status: 'completed', conclusion: 'skipped' },
      { name: 'other', status: 'completed', conclusion: 'neutral' },
    ];
    assert.deepEqual(greenness(runs), {
      waiting: [],
      failed: [],
      missing: REQUIRED.filter((name) => name !== 'check'),
    });
  });

  const codeql = (
    /** @type {number} */ id,
    /** @type {string} */ started_at,
    /** @type {string} */ conclusion,
  ) => ({ name: 'codeql (actions)', status: 'completed', conclusion, id, started_at });
  const required = REQUIRED.map((name) => ({ name, status: 'completed', conclusion: 'success' }));

  it('judges only the newest run of a name: a superseded cancelled run and a newer success are green', () => {
    const runs = [
      ...required,
      codeql(2, '2026-12-30T22:14:00Z', 'success'),
      codeql(1, '2026-12-30T22:13:00Z', 'cancelled'),
    ];
    assert.deepEqual(greenness(runs), { waiting: [], failed: [], missing: [] });
  });

  it('refuses when the newest run of a name is cancelled', () => {
    const runs = [
      ...required,
      codeql(1, '2026-12-30T22:13:00Z', 'success'),
      codeql(2, '2026-12-30T22:14:00Z', 'cancelled'),
    ];
    assert.deepEqual(greenness(runs).failed, ['codeql (actions) (cancelled)']);
  });

  it('takes the higher id when two runs of a name started at once', () => {
    const at = '2026-12-30T22:13:00Z';
    assert.deepEqual(
      greenness([...required, codeql(5, at, 'failure'), codeql(4, at, 'success')]).failed,
      ['codeql (actions) (failure)'],
    );
    assert.deepEqual(
      greenness([...required, codeql(4, at, 'failure'), codeql(5, at, 'success')]).failed,
      [],
    );
  });
});

describe('revisionOf and holdComment', () => {
  it('reads the artifact’s revision from the description', () => {
    assert.equal(revisionOf(`the artifact \`visual-diff-${REVISION}\``), REVISION);
    assert.equal(revisionOf(null), null);
  });

  it('marks the comment with the head', () => {
    assert.ok(holdComment(HEAD, LAST, REVISION).includes(`${MARKER} at \`${HEAD}\``));
  });
});
