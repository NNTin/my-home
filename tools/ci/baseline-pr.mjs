// @ts-check
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BRANCH = 'bot/visual-baseline';
export const BASELINE = '.claude/skills/my-home-environments/scripts/visual-baseline.json';
const SCRIPT = '.claude/skills/my-home-environments/scripts/visual-diff.sh';

export const USAGE = `baseline-pr.mjs <shots> <revision> <run url>

On a push to develop, after its visual-diff shards shot the views (docs/ci.md § A pull request that changes
views). <shots> is where the run's visual-diff artifacts were downloaded: every directory "first" in it that holds
a manifest.json is one shard's first shoot. The checkout is develop's head, with the GitHub App's credentials
(docs/deployment.md § The preview of develop, "The App"), so that the pull request starts CI.
Only a shard whose job passed counts (its two shoots matched and the data stayed the same; the job list of RUN_ID
in GITHUB_REPOSITORY, read with RUN_TOKEN): a first shoot of a shard that failed or did not finish is left out.
It writes those hashes into ${BASELINE} with visual-diff.sh baseline. When views changed, it commits that to
${BRANCH}, pushes it (replacing what it held) and opens the pull request into develop, or updates the open one,
naming each changed view in backticks, and writes what the next step (baseline-comment.mjs) shows on it to
COMMENT_PLAN: the pull request, the changed views, their hashes on develop and the shoots. When none changed, it
closes an open one: develop already matches.
Exit 0 done or nothing to do, 1 a step failed, 2 on usage errors.`;

/**
 * @typedef {{ status: number | null, stdout: string }} Ran
 * @typedef {{ number: string, revision: string, views: string[], old: Record<string, string>, dirs: string[] }} Plan
 * @typedef {{
 *   run: (command: string, args: string[]) => Ran,
 *   shoots: (dir: string) => string[],
 *   passed: () => string[] | null,
 *   write: (name: string, text: string) => string,
 *   old: () => Record<string, string>,
 *   plan: (plan: Plan) => void,
 *   out: (line: string) => void,
 *   summary: (text: string) => void,
 * }} Deps
 */

/** @param {string} dir */
export function firstShoots(dir) {
  /** @type {string[]} */
  const found = [];
  if (!existsSync(dir)) return found;
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    const at = path.join(entry.parentPath, entry.name);
    if (entry.isDirectory() && entry.name === 'first' && existsSync(path.join(at, 'manifest.json')))
      found.push(at);
  }
  return found.sort();
}

/** @param {string} name */
export function shardOf(name) {
  const match = /\(visual-diff (\d+)\/(\d+)\)$/.exec(name);
  return match ? `${match[1]}-of-${match[2]}` : null;
}

/**
 * @param {readonly string[]} dirs
 * @param {readonly string[]} passed
 */
export function passedShoots(dirs, passed) {
  return dirs.filter((dir) => {
    const part = /-shard-(\d+-of-\d+)\/first$/.exec(dir.replaceAll(path.sep, '/'))?.[1];
    return part !== undefined && passed.includes(part);
  });
}

/** @param {string} said */
export function changedViews(said) {
  const line = said.split('\n').find((text) => text.startsWith('baseline '));
  if (!line) return null;
  const changed = /; changed: (.+)$/.exec(line)?.[1];
  if (changed) return changed.split(', ').filter(Boolean);
  return /; unchanged$/.test(line) ? [] : null;
}

/**
 * @param {readonly string[]} views
 * @param {string} revision
 * @param {string} url
 */
export function body(views, revision, url) {
  return [
    `The run of \`develop\` at \`${revision.slice(0, 7)}\` (${url}) shot these views differently from \`visual-baseline.json\`, which \`develop\` only reports against:`,
    '',
    ...views.map((view) => `- \`${view}\``),
    '',
    "Each one changed because a pull request merged into `develop` since the baseline was last set changed what it shows. The comment below shows each one before and after; the pictures are also in that run's artifact `visual-diff-" +
      revision +
      "` (each shard's `first/`). It merges itself once its checks pass, unless it flaps (`docs/ci.md` § A pull request that changes views). A newer run of `develop` updates this pull request and its comment.",
    '',
    '🤖 Opened by the job `visual-baseline` (`tools/ci/baseline-pr.mjs`)',
    '',
  ].join('\n');
}

/**
 * @param {string} shots
 * @param {Pick<Deps, 'shoots' | 'passed' | 'out'>} deps
 * @returns {string[] | number}
 */
function shootsToSet(shots, { shoots, passed, out }) {
  const parts = passed();
  if (parts === null) {
    out("::error::the run's visual-diff jobs could not be listed: nothing was set");
    return 1;
  }
  const found = shoots(shots);
  const dirs = passedShoots(found, parts);
  for (const dir of found.filter((dir) => !dirs.includes(dir)))
    out(`::warning::${dir} is left out: its visual-diff shard did not pass`);
  return dirs;
}

/**
 * @param {{ number: string, where: string, revision: string, views: string[], before: Record<string, string>, dirs: string[] }} done
 * @param {Pick<Deps, 'plan' | 'out'>} deps
 */
function handOver({ number, where, revision, views, before, dirs }, { plan, out }) {
  const pull = number || (/\/pull\/(\d+)\s*$/.exec(where)?.[1] ?? '');
  if (!pull) {
    out(`::warning::the pull request's number is not in "${where}": no comment shows its views`);
    return;
  }
  const old = Object.fromEntries(
    views.flatMap((view) => {
      const hash = before[view];
      return hash && /^[0-9a-f]{64}$/.test(hash) ? [[view, hash]] : [];
    }),
  );
  plan({ number: pull, revision, views, old, dirs });
}

/**
 * @param {string[]} args
 * @param {Deps} deps
 */
export function main(args, { run, shoots, passed, write, old, plan, out, summary }) {
  const [shots, revision, url, ...rest] = args;
  if (!shots || !revision || !url || rest.length || !/^[0-9a-f]{40}$/.test(revision)) {
    out(`::error::usage: ${USAGE}`);
    return 2;
  }
  const short = revision.slice(0, 7);
  const dirs = shootsToSet(shots, { shoots, passed, out });
  if (typeof dirs === 'number') return dirs;
  if (!dirs.length) {
    out(`no visual-diff shoot of ${short} in ${shots}: nothing to set`);
    return 0;
  }
  out(`${dirs.length} shoot(s): ${dirs.join(', ')}`);
  const before = old();
  const merged = run(SCRIPT, ['baseline', ...dirs]);
  out(merged.stdout.trim());
  const views = changedViews(merged.stdout);
  if (merged.status !== 0 || views === null) {
    out('::error::visual-diff.sh baseline could not set the baseline from these shoots');
    return 1;
  }
  const open = run('gh', [
    'pr',
    'list',
    '--head',
    BRANCH,
    '--state',
    'open',
    '--json',
    'number',
    '--jq',
    '.[0].number // ""',
  ]);
  if (open.status !== 0) {
    out('::error::the open pull requests could not be listed');
    return 1;
  }
  const number = open.stdout.trim();
  if (!views.length) {
    out(`develop's baseline matches ${short}'s views`);
    if (!number) return 0;
    const closed = run('gh', [
      'pr',
      'close',
      number,
      '--comment',
      `develop at \`${short}\` shoots every view as its baseline says: nothing to set.`,
    ]);
    return closed.status === 0 ? 0 : 1;
  }
  const title = `test(visual): the baseline from develop at ${short}`;
  for (const step of [
    ['switch', '-C', BRANCH],
    ['add', BASELINE],
    ['commit', '-m', `${title}\n\nShot by ${url}.`],
    ['push', '--force', 'origin', `HEAD:refs/heads/${BRANCH}`],
  ]) {
    if (run('git', step).status !== 0) {
      out(`::error::git ${step[0]} failed: see its message above`);
      return 1;
    }
  }
  const file = write('body.md', body(views, revision, url));
  const done = number
    ? run('gh', ['pr', 'edit', number, '--title', title, '--body-file', file])
    : run('gh', [
        'pr',
        'create',
        '--base',
        'develop',
        '--head',
        BRANCH,
        '--title',
        title,
        '--body-file',
        file,
      ]);
  if (done.status !== 0) {
    out('::error::the pull request could not be opened or updated');
    return 1;
  }
  const where = number ? `#${number}` : done.stdout.trim();
  handOver({ number, where, revision, views, before, dirs }, { plan, out });
  out(
    `${views.length} view(s) changed: ${views.join(', ')}; ${number ? 'updated' : 'opened'} ${where}`,
  );
  summary(
    `### The visual baseline from \`${short}\`\n\n${views.map((view) => `\`${view}\``).join(', ')} changed: ${where} sets them.\n`,
  );
  return 0;
}

/** @returns {Deps} */
export const realDeps = () => ({
  run: (command, args) => {
    const ran = spawnSync(command, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    return { status: ran.status, stdout: ran.stdout ?? '' };
  },
  shoots: firstShoots,
  passed: () => {
    const ran = spawnSync(
      'gh',
      [
        'api',
        '--paginate',
        `repos/${process.env.GITHUB_REPOSITORY ?? ''}/actions/runs/${process.env.RUN_ID ?? ''}/jobs?filter=latest&per_page=100`,
        '--jq',
        '.jobs[] | select(.conclusion == "success") | .name',
      ],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'inherit'],
        env: { ...process.env, GH_TOKEN: process.env.RUN_TOKEN ?? '' },
      },
    );
    if (ran.status !== 0) return null;
    return (ran.stdout ?? '')
      .split('\n')
      .map(shardOf)
      .filter((part) => part !== null);
  },
  write: (name, text) => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'baseline-pr-')), name);
    writeFileSync(file, text);
    return file;
  },
  old: () => {
    try {
      const views = JSON.parse(readFileSync(BASELINE, 'utf8')).views;
      return views && typeof views === 'object' ? views : {};
    } catch {
      return {};
    }
  },
  plan: (plan) => {
    if (process.env.COMMENT_PLAN) writeFileSync(process.env.COMMENT_PLAN, JSON.stringify(plan));
  },
  out: (line) => console.log(line),
  summary: (text) => {
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  },
});

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2), realDeps());
