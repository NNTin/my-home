import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BASELINE, BRANCH, chooseBaseline, DEVELOP, main, TITLE } from './night-baseline.mjs';

const R = 'a'.repeat(40);
const S = 'b'.repeat(40);
const MERGE = 'c'.repeat(40);
const CODE = 'd'.repeat(40);
const LATER = 'e'.repeat(40);
const HEAD = '1'.repeat(40);
const RUN = 'https://github.com/NNTin/my-home/actions/runs/52929';

const baselineCommit = (sha, at, number) => ({
  sha,
  subject: `${TITLE}${at.slice(0, 7)} (#${number})`,
  files: [BASELINE],
});
const codeCommit = (sha) => ({
  sha,
  subject: 'feat(render): a new view',
  files: ['apps/web/a.ts'],
});
const hashes = (view) => JSON.stringify({ browser: 'chromium', views: { 'cutaway-fast': view } });
const differs = (file, shot) => JSON.parse(file).views['cutaway-fast'] !== shot;

function repo({ after = [], branch, runSha, files }) {
  const by = new Map(after.map((commit) => [commit.sha, commit]));
  const ok = (stdout = '') => ({ status: 0, stdout });
  const one = {
    '--format=%s': (sha) => ok(`${by.get(sha)?.subject ?? ''}\n`),
    '--format=%b': (sha) => ok(by.get(sha)?.body ?? ''),
    '--format=%s%n%b': () => ok(branch ? branch.message : ''),
  };
  const log = (rest) => {
    if (rest[0] === '-1') return one[rest[1]](rest[2]);
    if (rest.includes('--format=%H%x09%s'))
      return ok(after.map(({ sha, subject }) => `${sha}\t${subject}`).join('\n'));
    return ok(after.map(({ subject }) => subject).join('\n'));
  };
  const show = (rest) => {
    const at = rest[0].split(':')[0];
    return at in files ? ok(files[at]) : { status: 128, stdout: '' };
  };
  const commands = {
    'merge-base': () => ok(),
    'rev-list': () => ok(after.map(({ sha }) => sha).join('\n')),
    log,
    'diff-tree': (rest) => ok((by.get(rest.at(-1))?.files ?? []).join('\n')),
    'rev-parse': (rest) =>
      branch && rest.at(-1) === `${BRANCH}^{commit}`
        ? ok(`${branch.sha}\n`)
        : { status: 1, stdout: '' },
    show,
  };
  const git = ([command, ...rest]) => commands[command](rest);
  const seen = { env: [], summary: '', out: [], file: '' };
  const deps = {
    git,
    runSha: (id) => (typeof runSha === 'function' ? runSha(id) : runSha),
    write: (_file, text) => (seen.file = text),
    env: (line) => seen.env.push(line),
    summary: (text) => (seen.summary += text),
    out: (line) => seen.out.push(line),
  };
  return { deps, seen };
}

describe('the baseline the nightly compares staging with', () => {
  it('takes the pending baseline pull request when develop shot it for the commit staging runs', () => {
    const branch = {
      sha: HEAD,
      message: `${TITLE}${R.slice(0, 7)}\nShot by ${RUN}.\n`,
    };
    const { deps, seen } = repo({
      branch,
      runSha: R,
      files: { [R]: hashes('old'), [HEAD]: hashes('new') },
    });
    assert.equal(main([R, '/tmp/out.json'], deps), 0);
    assert.equal(seen.file, hashes('new'));
    assert.deepEqual(seen.env, [
      'VISUAL_BASELINE_FILE=/tmp/out.json',
      `VISUAL_BASELINE_AT=${HEAD}`,
    ]);
    assert.match(seen.summary, /develop's run of aaaaaaa shot .* not merged yet/);
    assert.equal(differs(seen.file, 'new'), false, 'staging rendering as develop shot it passes');
    assert.equal(differs(seen.file, 'other'), true, 'a real difference still fails');
  });

  it('takes the merge of its own shoot even after other commits, once the branch moved on', () => {
    const own = {
      ...baselineCommit(MERGE, R, 1347),
      body: 'Shot by https://github.com/NNTin/my-home/actions/runs/7.\n',
    };
    const after = [baselineCommit(LATER, S, 1340), codeCommit(CODE), own];
    const branch = { sha: HEAD, message: `${TITLE}${S.slice(0, 7)}\nShot by ${RUN}.\n` };
    const files = {
      [R]: hashes('stale'),
      [LATER]: hashes('stale'),
      [MERGE]: hashes('r'),
      [HEAD]: hashes('s'),
    };
    const shots = (id) => (id === '7' ? R : S);
    const { deps, seen } = repo({ after, branch, runSha: shots, files });
    assert.equal(main([R, '/tmp/out.json'], deps), 0);
    assert.equal(seen.file, hashes('r'));
    assert.match(seen.summary, /as develop merged it at ccccccc/);
    const elsewhere = repo({ after, branch, runSha: () => S, files });
    assert.equal(main([R, '/tmp/out.json'], elsewhere.deps), 0);
    assert.equal(
      elsewhere.seen.file,
      hashes('stale'),
      'a merge whose run shot another commit is not taken',
    );
  });

  it('takes the baseline commits merged right after it, and stops at the first other change', () => {
    const after = [
      baselineCommit(MERGE, R, 1347),
      codeCommit(CODE),
      baselineCommit(LATER, CODE, 1350),
    ];
    const choice = chooseBaseline({ revision: R, after, branch: undefined });
    assert.equal(choice.sha, MERGE);
    assert.match(choice.why, /1 baseline commit\(s\) after aaaaaaa/);
    assert.equal(
      chooseBaseline({ revision: R, after: [codeCommit(CODE)], branch: undefined }).sha,
      R,
    );
  });

  it('never takes a shoot of another commit, and warns when one is not merged', () => {
    const branch = { sha: HEAD, shotAt: S, run: RUN, merged: false };
    const choice = chooseBaseline({ revision: R, after: [], branch });
    assert.equal(choice.sha, R);
    assert.match(
      choice.warning ?? '',
      /shot at bbbbbbb, not at aaaaaaa, and develop has not merged it/,
    );
    const merged = chooseBaseline({ revision: R, after: [], branch: { ...branch, merged: true } });
    assert.equal(merged.sha, R);
    assert.equal(merged.warning, undefined);
  });

  it('trusts the branch only when its run shot that very commit', () => {
    const branch = { sha: HEAD, message: `${TITLE}${R.slice(0, 7)}\nShot by ${RUN}.\n` };
    const files = { [R]: hashes('at-r'), [HEAD]: hashes('branch') };
    const unread = repo({ branch, runSha: undefined, files });
    assert.equal(main([R, '/tmp/out.json'], unread.deps), 0);
    assert.equal(unread.seen.file, hashes('at-r'));
    const another = repo({ branch, runSha: S, files });
    assert.equal(main([R, '/tmp/out.json'], another.deps), 0);
    assert.equal(another.seen.file, hashes('at-r'));
  });

  it('fails when the baseline cannot be read, and refuses a wrong call', () => {
    const { deps, seen } = repo({ files: {} });
    assert.equal(main([R, '/tmp/out.json'], deps), 1);
    assert.match(seen.out.at(-1), /could not be read/);
    assert.equal(main(['abc', '/tmp/out.json'], deps), 2);
    assert.equal(DEVELOP, 'refs/remotes/origin/develop');
  });
});
