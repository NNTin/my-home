// @ts-check
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  ATTACH_LIMIT,
  MARKER,
  isPlan,
  main,
  picturesOf,
  runsIn,
  table,
} from './baseline-comment.mjs';

const REVISION = 'c'.repeat(40);
/** @param {string} text */
const sha = (text) => createHash('sha256').update(text).digest('hex');

/**
 * @param {string} file
 * @param {string} text
 */
function put(file, text) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/**
 * @param {{
 *   views?: string[], old?: Record<string, string>, token?: string, plan?: string | null,
 *   messages?: string, download?: (id: string) => boolean, comment?: number, mine?: string[] | null,
 * }} given
 */
function run({
  views = ['phone', 'steep', 'orbit', 'brand-new'],
  old = { phone: sha('phone old'), steep: sha('steep old'), orbit: sha('orbit older') },
  token = 'pat',
  plan,
  messages = 'test(visual): the baseline (#9)\n\nShot by https://github.com/o/r/actions/runs/7.\0older (#5)\n\nfrom run 3',
  download = (id) => id === '7',
  comment = 0,
  mine = [`table\n\n🤖 ${MARKER} (x)`],
} = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'baseline-comment-test-'));
  const shoot = path.join(root, 'shots', 'visual-diff-x-shard-1-of-1', 'first');
  for (const view of views) put(path.join(shoot, `${view}.png`), `${view} new`);
  put(path.join(shoot, 'manifest.json'), '{}');
  const work = path.join(root, 'work');
  /** @type {{ command: string, args: string[], cwd?: string, token: string, body?: string }[]} */
  const calls = [];
  /** @type {string[]} */
  const lines = [];
  const planFile = path.join(root, 'plan.json');
  const text =
    plan === undefined
      ? JSON.stringify({ number: '9', revision: REVISION, views, old, dirs: [shoot] })
      : plan;
  const code = main([planFile], {
    run: (command, args, options) => {
      /** @type {(typeof calls)[number]} */
      const call = { command, args, ...options };
      calls.push(call);
      if (args[0] === 'api' && args[1] === 'user') return { status: 0, stdout: 'nntin-bot\n' };
      if (args[0] === 'api' && args[1] === '--paginate')
        return mine === null
          ? { status: 1, stdout: '' }
          : { status: 0, stdout: mine.map((body) => `${JSON.stringify(body)}\n`).join('') };
      if (args[0] === 'api') return { status: 0, stdout: messages };
      if (args[0] === 'run' && args[1] === 'download') {
        const id = args[2] ?? '';
        if (!download(id)) return { status: 1, stdout: '' };
        const dir = args[args.indexOf('--dir') + 1] ?? '';
        const art = path.join(dir, `visual-diff-${id}-shard-1-of-1`);
        put(path.join(art, 'first', 'phone.png'), 'phone old');
        put(path.join(art, 'second', 'steep.png'), 'steep old');
        put(path.join(art, 'first', 'orbit.png'), 'orbit old');
        put(path.join(art, 'second', 'diff-phone.png'), 'phone old');
        return { status: 0, stdout: '' };
      }
      if (args[0] === 'pr' && args[1] === 'comment') {
        call.body = readFileSync(path.join(options.cwd ?? '', 'comment.md'), 'utf8');
        return { status: comment, stdout: '' };
      }
      return { status: 0, stdout: '' };
    },
    env: { GH_TOKEN: token, RUN_TOKEN: 'run', GITHUB_REPOSITORY: 'o/r' },
    work: () => {
      mkdirSync(work, { recursive: true });
      return work;
    },
    read: () => text,
    out: (line) => lines.push(line),
    summary: () => {},
  });
  const posted = calls.find((call) => call.args[0] === 'pr');
  return { code, calls, lines: lines.join('\n'), posted, work };
}

describe('baseline-comment.mjs', () => {
  it('posts one comment with each changed view before and after, attaching only those pictures', () => {
    const ran = run();
    assert.equal(ran.code, 0);
    assert.ok(ran.posted);
    assert.equal(ran.posted.token, 'pat');
    assert.equal(ran.posted.cwd, ran.work);
    assert.deepEqual(ran.posted.args.slice(0, 8), [
      'pr',
      'comment',
      '9',
      '--repo',
      'o/r',
      '--edit-last',
      '--body-file',
      'comment.md',
    ]);
    const attached = ran.posted.args.filter((_, at, all) => all[at - 1] === '--attach');
    assert.deepEqual(attached, [
      'before/phone.png',
      'after/phone.png',
      'before/steep.png',
      'after/steep.png',
      'after/orbit.png',
      'after/brand-new.png',
    ]);
    for (const file of attached) assert.ok(existsSync(path.join(ran.work, file)), file);
    assert.equal(readFileSync(path.join(ran.work, 'before/phone.png'), 'utf8'), 'phone old');
    const body = ran.posted.body ?? '';
    assert.match(
      body,
      /\| `phone` \| !\[phone, before\]\(before\/phone\.png\) \| !\[phone, after\]\(after\/phone\.png\) \|/,
    );
    assert.match(body, /\| `orbit` \| not available \| !\[orbit, after\]\(after\/orbit\.png\) \|/);
    assert.match(body, /\| `brand-new` \| not available \| !\[brand-new, after\]/);
  });

  it("posts a new comment when nntin-bot's newest comment there is not its own, or none", () => {
    for (const mine of [[`a\n🤖 ${MARKER} (x)`, 'a note on why a view changed'], [], null]) {
      const ran = run({ mine });
      assert.equal(ran.code, 0);
      assert.ok(ran.posted);
      assert.ok(!ran.posted.args.includes('--edit-last'), JSON.stringify(mine));
    }
    const listing = run().calls.find((call) => call.args[1] === '--paginate');
    assert.equal(listing?.token, 'run');
    assert.match(listing?.args[2] ?? '', /^repos\/o\/r\/issues\/9\/comments/);
    assert.match(listing?.args[4] ?? '', /select\(\.user\.login == "nntin-bot"\)/);
  });

  it('downloads with the run token, the newest named run first, and stops once every view is found', () => {
    const ran = run({ views: ['phone'], old: { phone: sha('phone old') } });
    const downloads = ran.calls.filter((call) => call.args[1] === 'download');
    assert.deepEqual(
      downloads.map((call) => [call.args[2], call.token]),
      [['7', 'run']],
    );
    assert.equal(ran.calls[0]?.token, 'run');
  });

  it('says "not available" for a before picture whose artifact expired, and still shows the after one', () => {
    const ran = run({ download: () => false });
    assert.equal(ran.code, 0);
    assert.deepEqual(
      ran.calls.filter((call) => call.args[1] === 'download').map((call) => call.args[2]),
      ['7', '3'],
    );
    assert.match(ran.lines, /run 7's visual-diff artifacts could not be downloaded/);
    const body = ran.posted?.body ?? '';
    assert.match(body, /\| `phone` \| not available \| !\[phone, after\]\(after\/phone\.png\) \|/);
    assert.ok(!ran.posted?.args.some((arg) => arg.startsWith('before/')));
  });

  it('warns and comments nothing without the secret', () => {
    const ran = run({ token: '' });
    assert.equal(ran.code, 0);
    assert.deepEqual(ran.calls, []);
    assert.match(
      ran.lines,
      /::warning::the secret VISUAL_COMMENT_TOKEN is not set: #9 gets no pictures/,
    );
  });

  it('fails visibly when the upload fails, and touches nothing else', () => {
    const ran = run({ comment: 1 });
    assert.equal(ran.code, 1);
    assert.match(ran.lines, /::error::the pictures could not be uploaded to #9/);
    assert.ok(!ran.calls.some((call) => ['edit', 'close', 'create'].includes(call.args[1] ?? '')));
  });

  it('does nothing without a plan, and fails on a plan of another shape', () => {
    const none = run({ plan: null });
    assert.equal(none.code, 0);
    assert.deepEqual(none.calls, []);
    assert.equal(run({ plan: '{"number":"9"}' }).code, 1);
    assert.equal(run({ plan: 'not json' }).code, 1);
    assert.ok(!isPlan({ number: '9', revision: REVISION, views: ['../x'], old: {}, dirs: [] }));
  });

  it(`keeps one comment within ${ATTACH_LIMIT} pictures`, () => {
    const views = Array.from({ length: 60 }, (_, at) => `v${at}`);
    const ran = run({ views, old: {} });
    assert.equal(ran.posted?.args.filter((arg) => arg === '--attach').length, ATTACH_LIMIT);
    assert.match(ran.lines, /::warning::over 50 pictures: v50, v51, .*, v59 not shown/);
    assert.match(ran.posted?.body ?? '', /`v59`: not shown/);
  });

  it('reads the runs named in the commits, the newest first', () => {
    assert.deepEqual(
      runsIn(
        'a\n\nShot by https://github.com/o/r/actions/runs/52.\0b from run 40, then from run 41\0c',
      ),
      ['52', '41', '40'],
    );
    assert.deepEqual(runsIn(''), []);
  });

  it("takes a view's pictures only from a shoot, never its diff", () => {
    const root = mkdtempSync(path.join(tmpdir(), 'baseline-comment-test-'));
    put(path.join(root, 'a', 'first', 'phone.png'), '1');
    put(path.join(root, 'a', 'second', 'diff-phone.png'), '2');
    put(path.join(root, 'b', 'phone.png'), '3');
    assert.deepEqual(
      picturesOf(root, 'phone').map((file) => path.relative(root, file)),
      [path.join('a', 'first', 'phone.png')],
    );
    assert.deepEqual(picturesOf(path.join(root, 'missing'), 'phone'), []);
  });

  it('writes the table with local paths for gh to replace', () => {
    const text = table(['a'], new Set(), new Set(['a']), REVISION);
    assert.match(text, /\| View \| Before \| After \|/);
    assert.match(text, /\| `a` \| not available \| !\[a, after\]\(after\/a\.png\) \|/);
  });
});
