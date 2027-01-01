// @ts-check
import { spawnSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const BASELINE = '.claude/skills/my-home-environments/scripts/visual-baseline.json';
export const DEVELOP = 'refs/remotes/origin/develop';
export const BRANCH = 'refs/remotes/origin/bot/visual-baseline';
export const TITLE = 'test(visual): the baseline from develop at ';
const MOST_AFTER = 50;

export const USAGE = `night-baseline.mjs <revision> <out>

Writes to <out> the visual baseline that holds for <revision>, the commit staging runs, for the nightly's
visual-diff (docs/ci.md § After merge and overnight). A commit that changes a view gets its hashes only from
develop's own run of it, as the bot's pull request from bot/visual-baseline (docs/ci.md § A pull request that
changes views), which merges after it. So the baseline at <revision> itself can be one merge behind. It takes:
- the head of bot/visual-baseline, when the run it names ("Shot by <run url>") shot <revision>: the hashes of
  <revision>'s own render, merged or not yet;
- else the commit on develop that merged that shoot ("the baseline from develop at <revision>"), when it sets
  the baseline alone and its run shot <revision>;
- else the baseline after the baseline commits that follow <revision> on develop's first-parent history, up to
  the first commit that changes anything else: each set hashes that <revision> already renders;
- else the baseline at <revision>.
A shoot of another commit and a baseline past another change are never taken, so a view that <revision> renders
differently still fails. It appends VISUAL_BASELINE_FILE and VISUAL_BASELINE_AT (the commit it read) to
GITHUB_ENV, says which it took and why in the step summary, and warns when bot/visual-baseline holds a shoot of
another commit that develop has not merged. Needs the histories of <revision>, develop and bot/visual-baseline
(fetch.mjs), and GH_TOKEN (actions: read) to read the run.
Exit 0 written, 1 the baseline could not be read, 2 on usage errors.`;

/**
 * @typedef {{ sha: string, subject: string, files: string[] }} After
 * @typedef {{ sha: string, shotAt: string | undefined, run: string | undefined, merged: boolean }} Branch
 * @typedef {{ sha: string, why: string, warning?: string }} Choice
 * @typedef {{ sha: string, run: string }} Merged
 */

const short = (/** @type {string} */ sha) => sha.slice(0, 7);

/** @param {After} commit */
export const setsBaselineOnly = (commit) =>
  commit.subject.startsWith(TITLE) && commit.files.length === 1 && commit.files[0] === BASELINE;

/**
 * @param {{ revision: string, after: After[], branch: Branch | undefined, merged?: Merged | undefined }} given
 * @returns {Choice}
 */
export function chooseBaseline({ revision, after, branch, merged }) {
  const other =
    branch?.shotAt && branch.shotAt !== revision && !branch.merged
      ? `bot/visual-baseline holds the baseline shot at ${short(branch.shotAt)}, not at ${short(revision)}, and develop has not merged it: a view that ${short(branch.shotAt)} changed may differ here`
      : undefined;
  if (branch?.shotAt === revision)
    return {
      sha: branch.sha,
      why: `the baseline develop's run of ${short(revision)} shot (bot/visual-baseline at ${short(branch.sha)}, ${branch.run}), ${branch.merged ? 'merged' : 'not merged yet'}`,
    };
  if (merged)
    return {
      sha: merged.sha,
      why: `the baseline develop's run of ${short(revision)} shot, as develop merged it at ${short(merged.sha)} (${merged.run})`,
      ...(other && { warning: other }),
    };
  const taken = [];
  for (const commit of after) {
    if (!setsBaselineOnly(commit)) break;
    taken.push(commit);
  }
  const last = taken.at(-1);
  const choice = last
    ? {
        sha: last.sha,
        why: `the baseline at ${short(last.sha)}: ${taken.length} baseline commit(s) after ${short(revision)} and no other change`,
      }
    : { sha: revision, why: `the baseline at ${short(revision)}` };
  return other ? { ...choice, warning: other } : choice;
}

/**
 * @typedef {{
 *   git: (args: string[]) => { status: number | null, stdout: string },
 *   runSha: (id: string) => string | undefined,
 *   write: (file: string, text: string) => void,
 *   env: (line: string) => void,
 *   summary: (text: string) => void,
 *   out: (line: string) => void,
 * }} Deps
 */

/** @param {Deps} deps @param {string} revision @returns {After[]} */
function afterOnDevelop({ git }, revision) {
  if (git(['merge-base', '--is-ancestor', revision, DEVELOP]).status !== 0) return [];
  const listed = git(['rev-list', '--first-parent', '--reverse', `${revision}..${DEVELOP}`]);
  /** @type {After[]} */
  const found = [];
  for (const sha of listed.stdout.split('\n').filter(Boolean).slice(0, MOST_AFTER)) {
    const subject = git(['log', '-1', '--format=%s', sha]).stdout.trim();
    const files = git(['diff-tree', '--no-commit-id', '--name-only', '-r', sha])
      .stdout.split('\n')
      .filter(Boolean);
    const commit = { sha, subject, files };
    found.push(commit);
    if (!setsBaselineOnly(commit)) break;
  }
  return found;
}

/** @param {Deps} deps @param {string} revision @returns {Merged | undefined} */
function mergedOnDevelop({ git, runSha }, revision) {
  if (git(['merge-base', '--is-ancestor', revision, DEVELOP]).status !== 0) return undefined;
  const listed = git([
    'log',
    '--first-parent',
    '--reverse',
    '-n',
    '200',
    '--format=%H%x09%s',
    `${revision}..${DEVELOP}`,
  ]);
  for (const line of listed.stdout.split('\n')) {
    const [sha = '', subject = ''] = line.split('\t');
    if (!subject.startsWith(`${TITLE}${short(revision)}`)) continue;
    const files = git(['diff-tree', '--no-commit-id', '--name-only', '-r', sha])
      .stdout.split('\n')
      .filter(Boolean);
    if (!setsBaselineOnly({ sha, subject, files })) continue;
    const run = /Shot by (https:\/\/\S+\/actions\/runs\/(\d+))/.exec(
      git(['log', '-1', '--format=%b', sha]).stdout,
    );
    if (run?.[1] && run[2] && runSha(run[2]) === revision) return { sha, run: run[1] };
  }
  return undefined;
}

/** @param {Deps} deps @returns {Branch | undefined} */
function branchHead({ git, runSha }) {
  const head = git(['rev-parse', '--verify', '-q', `${BRANCH}^{commit}`]);
  if (head.status !== 0) return undefined;
  const sha = head.stdout.trim();
  const message = git(['log', '-1', '--format=%s%n%b', sha]).stdout;
  const subject = message.split('\n')[0] ?? '';
  const run = /Shot by (https:\/\/\S+\/actions\/runs\/(\d+))/.exec(message);
  const shot = run?.[2] ? runSha(run[2]) : undefined;
  const shotAt =
    shot && subject.startsWith(TITLE) && subject.slice(TITLE.length).startsWith(short(shot))
      ? shot
      : undefined;
  const subjects = git(['log', '--first-parent', '-n', '200', '--format=%s', DEVELOP]).stdout;
  const merged =
    shotAt !== undefined &&
    subjects.split('\n').some((line) => line.startsWith(`${TITLE}${short(shotAt)}`));
  return { sha, shotAt, run: run?.[1], merged };
}

/** @param {string[]} args @param {Deps} deps */
export function main(args, deps) {
  const [revision, file, ...rest] = args;
  if (!revision || !file || rest.length || !/^[0-9a-f]{40}$/.test(revision)) {
    deps.out(`::error::usage: ${USAGE}`);
    return 2;
  }
  const branch = branchHead(deps);
  const choice = chooseBaseline({
    revision,
    after: afterOnDevelop(deps, revision),
    branch,
    merged: branch?.shotAt === revision ? undefined : mergedOnDevelop(deps, revision),
  });
  const read = deps.git(['show', `${choice.sha}:${BASELINE}`]);
  if (read.status !== 0) {
    deps.out(`::error::the baseline at ${choice.sha} could not be read`);
    return 1;
  }
  deps.write(file, read.stdout);
  deps.env(`VISUAL_BASELINE_FILE=${file}`);
  deps.env(`VISUAL_BASELINE_AT=${choice.sha}`);
  deps.out(`staging runs ${short(revision)}: visual-diff compares with ${choice.why}`);
  deps.summary(
    `### The visual baseline of ${short(revision)}\n\nvisual-diff compares with ${choice.why}.\n${choice.warning ? `\n**${choice.warning}.**\n` : ''}`,
  );
  if (choice.warning) deps.out(`::warning::${choice.warning}`);
  return 0;
}

/** @returns {Deps} */
const realDeps = () => ({
  git: (args) => {
    const ran = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    return { status: ran.status, stdout: ran.stdout ?? '' };
  },
  runSha: (id) => {
    const ran = spawnSync(
      'gh',
      ['api', `repos/${process.env.GITHUB_REPOSITORY}/actions/runs/${id}`, '--jq', '.head_sha'],
      { encoding: 'utf8' },
    );
    const sha = (ran.stdout ?? '').trim();
    return ran.status === 0 && /^[0-9a-f]{40}$/.test(sha) ? sha : undefined;
  },
  write: (file, text) => writeFileSync(file, text),
  env: (line) => process.env.GITHUB_ENV && appendFileSync(process.env.GITHUB_ENV, `${line}\n`),
  summary: (text) =>
    process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, text),
  out: (line) => console.log(line),
});

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2), realDeps());
