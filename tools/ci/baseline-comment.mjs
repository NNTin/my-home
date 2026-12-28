// @ts-check
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASELINE } from './baseline-pr.mjs';

export const ATTACH_LIMIT = 50;
export const BEFORE_RUNS = 4;

export const MARKER = 'Posted by the job `visual-baseline`';

export const USAGE = `baseline-comment.mjs <plan>

After baseline-pr.mjs opened or updated the pull request from bot/visual-baseline (docs/ci.md § A pull request
that changes views). <plan> is the file it wrote (COMMENT_PLAN): the pull request, the changed views, their
hashes on develop and this run's shoots. It posts one comment on that pull request with a table of each changed
view before and after. It edits its own comment (gh pr comment --edit-last) only when the newest comment of the
token's user there is one it posted (the line "${MARKER}"); otherwise it posts a new one, so a comment of
nntin-bot by hand is never overwritten:
- After: <view>.png of this run's shoot.
- Before: <view>.png of a visual-diff artifact of the runs named in the last commits of develop that changed
  ${BASELINE} ("Shot by <run url>"), only if its sha256 is the view's hash on develop. Artifacts are kept for 14
  days and a view can be new: then the table says "not available".
Only these visual-diff renders are attached, nothing else. GH_TOKEN is the token that comments
(VISUAL_COMMENT_TOKEN, a classic token of nntin-bot: GitHub refuses uploads by an App's token); without it the
step warns and comments nothing. RUN_TOKEN (the run's own token) lists the commits and downloads the artifacts
of GITHUB_REPOSITORY. Exit 0 commented or nothing to do, 1 the comment failed, 2 on usage errors.`;

/**
 * @typedef {{ status: number | null, stdout: string }} Ran
 * @typedef {{ number: string, revision: string, views: string[], old: Record<string, string>, dirs: string[] }} Plan
 * @typedef {{
 *   run: (command: string, args: string[], options: { cwd?: string, token: string }) => Ran,
 *   env: { GH_TOKEN?: string | undefined, RUN_TOKEN?: string | undefined, GITHUB_REPOSITORY?: string | undefined },
 *   work: () => string,
 *   out: (line: string) => void,
 *   summary: (text: string) => void,
 * }} Deps
 */

/** @param {string} file */
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** @param {unknown} value @returns {value is Plan} */
export function isPlan(value) {
  if (!value || typeof value !== 'object') return false;
  const plan = /** @type {Record<string, unknown>} */ (value);
  return (
    typeof plan.number === 'string' &&
    /^\d+$/.test(plan.number) &&
    typeof plan.revision === 'string' &&
    Array.isArray(plan.views) &&
    plan.views.every((view) => typeof view === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(view)) &&
    Array.isArray(plan.dirs) &&
    plan.dirs.every((dir) => typeof dir === 'string') &&
    !!plan.old &&
    typeof plan.old === 'object'
  );
}

/** @param {string} messages */
export function runsIn(messages) {
  /** @type {string[]} */
  const ids = [];
  for (const message of messages.split('\0')) {
    const found = [...message.matchAll(/\/actions\/runs\/(\d+)|\bfrom run (\d+)/g)].map(
      (match) => match[1] ?? match[2] ?? '',
    );
    for (const id of found.reverse()) if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * @param {string} dir
 * @param {string} view
 */
export function picturesOf(dir, view) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name === `${view}.png` &&
        ['first', 'second'].includes(path.basename(entry.parentPath)),
    )
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
}

/**
 * @param {readonly string[]} views
 * @param {Set<string>} before
 * @param {Set<string>} after
 * @param {string} revision
 */
export function table(views, before, after, revision) {
  const cell = (/** @type {string} */ view, /** @type {string} */ side, has = false) =>
    has ? `![${view}, ${side}](${side}/${view}.png)` : 'not available';
  return [
    `### The changed views of \`develop\` at \`${revision.slice(0, 7)}\``,
    '',
    'Before is the picture behind the hash on `develop`, after the one this pull request sets. These are 3D renders of the viewer by the job `visual-diff`.',
    '',
    '| View | Before | After |',
    '|---|---|---|',
    ...views.map(
      (view) =>
        `| \`${view}\` | ${cell(view, 'before', before.has(view))} | ${cell(view, 'after', after.has(view))} |`,
    ),
    '',
    `🤖 ${MARKER} (\`tools/ci/baseline-comment.mjs\`); a newer run of \`develop\` edits it.`,
    '',
  ].join('\n');
}

/**
 * @param {Plan} plan
 * @param {string} work
 * @param {Deps} deps
 */
function beforePictures(plan, work, { run, env, out }) {
  /** @type {Set<string>} */
  const found = new Set();
  const wanted = plan.views.filter((view) => plan.old[view]);
  for (const view of plan.views.filter((view) => !plan.old[view]))
    out(`${view} has no hash on develop: no before picture`);
  if (!wanted.length) return found;
  const token = env.RUN_TOKEN ?? '';
  const commits = run(
    'gh',
    [
      'api',
      `repos/${env.GITHUB_REPOSITORY ?? ''}/commits?sha=develop&path=${BASELINE}&per_page=5`,
      '--jq',
      '[.[].commit.message] | join("\\u0000")',
    ],
    { token },
  );
  if (commits.status !== 0) {
    out(`::warning::the commits that set ${BASELINE} could not be listed: no before picture`);
    return found;
  }
  const runs = runsIn(commits.stdout).slice(0, BEFORE_RUNS);
  if (!runs.length) out('no run is named in the commits that set the baseline: no before picture');
  mkdirSync(path.join(work, 'before'), { recursive: true });
  for (const id of runs) {
    if (wanted.every((view) => found.has(view))) break;
    const dir = path.join(work, 'runs', id);
    const got = run(
      'gh',
      [
        'run',
        'download',
        id,
        '--repo',
        env.GITHUB_REPOSITORY ?? '',
        '--pattern',
        'visual-diff-*',
        '--dir',
        dir,
      ],
      { token },
    );
    if (got.status !== 0) {
      out(`run ${id}'s visual-diff artifacts could not be downloaded (kept for 14 days)`);
      continue;
    }
    for (const view of wanted.filter((view) => !found.has(view))) {
      const match = picturesOf(dir, view).find((file) => sha256(file) === plan.old[view]);
      if (!match) continue;
      copyFileSync(match, path.join(work, 'before', `${view}.png`));
      found.add(view);
      out(`${view}: before from run ${id}`);
    }
  }
  return found;
}

/**
 * @param {Plan} plan
 * @param {string} work
 */
function afterPictures(plan, work) {
  /** @type {Set<string>} */
  const found = new Set();
  mkdirSync(path.join(work, 'after'), { recursive: true });
  for (const view of plan.views) {
    const file = plan.dirs.map((dir) => path.join(dir, `${view}.png`)).find(existsSync);
    if (!file) continue;
    copyFileSync(file, path.join(work, 'after', `${view}.png`));
    found.add(view);
  }
  return found;
}

/**
 * @param {string} number
 * @param {Deps} deps
 */
export function ownLastComment(number, { run, env, out }) {
  const user = run('gh', ['api', 'user', '--jq', '.login'], { token: env.GH_TOKEN ?? '' });
  const login = user.stdout.trim();
  if (user.status !== 0 || !login) {
    out("the token's user is unknown: a new comment");
    return false;
  }
  const listed = run(
    'gh',
    [
      'api',
      '--paginate',
      `repos/${env.GITHUB_REPOSITORY ?? ''}/issues/${number}/comments?per_page=100`,
      '--jq',
      `.[] | select(.user.login == ${JSON.stringify(login)}) | .body | @json`,
    ],
    { token: env.RUN_TOKEN ?? '' },
  );
  if (listed.status !== 0) {
    out(`the comments of #${number} could not be listed: a new comment`);
    return false;
  }
  const last = listed.stdout.trim().split('\n').filter(Boolean).at(-1);
  if (!last) return false;
  try {
    return String(JSON.parse(last)).includes(MARKER);
  } catch {
    return false;
  }
}

/**
 * @param {string[]} args
 * @param {Deps & { read: (file: string) => string | null }} deps
 */
export function main(args, deps) {
  const { run, env, work, out, summary, read } = deps;
  const [file, ...rest] = args;
  if (!file || rest.length) {
    out(`::error::usage: ${USAGE}`);
    return 2;
  }
  const text = read(file);
  if (text === null) {
    out('no baseline pull request was opened or updated: nothing to show');
    return 0;
  }
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  if (!isPlan(parsed)) {
    out(`::error::${file} is not a plan of baseline-pr.mjs`);
    return 1;
  }
  const plan = parsed;
  if (!env.GH_TOKEN) {
    out(
      `::warning::the secret VISUAL_COMMENT_TOKEN is not set: #${plan.number} gets no pictures (docs/deployment.md § The secret VISUAL_COMMENT_TOKEN)`,
    );
    return 0;
  }
  const dir = work();
  const before = beforePictures(plan, dir, deps);
  const after = afterPictures(plan, dir);
  /** @type {string[]} */
  let shown = [];
  let files = 0;
  for (const view of plan.views) {
    const more = (before.has(view) ? 1 : 0) + (after.has(view) ? 1 : 0);
    if (files + more > ATTACH_LIMIT) break;
    shown = [...shown, view];
    files += more;
  }
  const left = plan.views.filter((view) => !shown.includes(view));
  if (left.length) out(`::warning::over ${ATTACH_LIMIT} pictures: ${left.join(', ')} not shown`);
  const bodyFile = path.join(dir, 'comment.md');
  writeFileSync(
    bodyFile,
    table(shown, before, after, plan.revision) +
      (left.length
        ? `\n${left.map((view) => `\`${view}\``).join(', ')}: not shown, over the ${ATTACH_LIMIT} pictures of one comment.\n`
        : ''),
  );
  const attach = shown.flatMap((view) => [
    ...(before.has(view) ? ['--attach', `before/${view}.png`] : []),
    ...(after.has(view) ? ['--attach', `after/${view}.png`] : []),
  ]);
  const done = run(
    'gh',
    [
      'pr',
      'comment',
      plan.number,
      '--repo',
      env.GITHUB_REPOSITORY ?? '',
      ...(ownLastComment(plan.number, deps) ? ['--edit-last'] : []),
      '--body-file',
      'comment.md',
      ...attach,
    ],
    { cwd: dir, token: env.GH_TOKEN },
  );
  if (done.status !== 0) {
    out(
      `::error::the pictures could not be uploaded to #${plan.number}: the pull request stays as it is (see gh's message above)`,
    );
    summary(`The comment with the pictures of #${plan.number} failed: see the step's log.\n`);
    return 1;
  }
  out(
    `#${plan.number}: ${shown.length} view(s), ${before.size} before and ${after.size} after picture(s)`,
  );
  summary(
    `The comment on #${plan.number} shows ${shown.length} view(s): ${before.size} with a before picture.\n`,
  );
  return 0;
}

/** @returns {Deps & { read: (file: string) => string | null }} */
export const realDeps = () => ({
  run: (command, args, { cwd, token }) => {
    const ran = spawnSync(command, args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
      env: { ...process.env, GH_TOKEN: token, VISUAL_COMMENT_TOKEN: '', RUN_TOKEN: '' },
    });
    return { status: ran.status, stdout: ran.stdout ?? '' };
  },
  env: {
    GH_TOKEN: process.env.GH_TOKEN,
    RUN_TOKEN: process.env.RUN_TOKEN,
    GITHUB_REPOSITORY: process.env.GITHUB_REPOSITORY,
  },
  work: () => mkdtempSync(path.join(tmpdir(), 'baseline-comment-')),
  read: (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null),
  out: (line) => console.log(line),
  summary: (text) => {
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  },
});

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2), realDeps());
