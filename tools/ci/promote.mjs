// @ts-check
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const USAGE = `promote.mjs <revision>

Fast-forwards main to <revision>, a commit of develop whose run passed every check, the preview's included.
It fetches main, then:
- main holds <revision> already (a later run promoted a newer commit first): it says so and pushes nothing;
- main is an ancestor of <revision>: it pushes <revision> to main, which deploys production and staging;
- main has commits that <revision> lacks: it names them and pushes nothing. Only this job pushes main
  (docs/ci.md § From develop to main), so this needs the owner.
The checkout's credentials are the GitHub App's (docs/deployment.md § The preview of develop, "The App"):
GITHUB_TOKEN cannot push past main's ruleset, and its push would start no run on main.
Exit 0 pushed or nothing to push, 1 main has diverged or git failed, 2 on usage errors.`;

const SHA = /^[0-9a-f]{40}$/;
const FETCH = [
  '-c',
  'http.lowSpeedLimit=1000',
  '-c',
  'http.lowSpeedTime=30',
  'fetch',
  '--no-tags',
  'origin',
  '+refs/heads/main:refs/remotes/origin/main',
];

/**
 * @typedef {{ status: number | null, stdout: string }} Ran
 * @typedef {{ git: (args: string[]) => Ran, out: (line: string) => void, summary: (text: string) => void }} Deps
 */

/**
 * @param {string[]} args
 * @param {Deps} deps
 */
export function main(args, { git, out, summary }) {
  const [revision, ...rest] = args;
  if (!revision || rest.length || !SHA.test(revision)) {
    out(`::error::promote.mjs takes one full commit sha, not "${args.join(' ')}"\n\n${USAGE}`);
    return 2;
  }
  const short = revision.slice(0, 7);
  let fetched = git(FETCH);
  if (fetched.status !== 0) {
    out('the fetch of main failed, once more');
    fetched = git(FETCH);
  }
  if (fetched.status !== 0) {
    out('::error::main could not be fetched: nothing was pushed');
    return 1;
  }
  const ancestor = (/** @type {string} */ a, /** @type {string} */ b) =>
    git(['merge-base', '--is-ancestor', a, b]).status;
  const held = ancestor(revision, 'origin/main');
  if (held === 0) {
    out(`main holds ${short} already: nothing to push`);
    summary(`### main holds \`${short}\` already\n\nA newer run promoted it first.\n`);
    return 0;
  }
  const behind = ancestor('origin/main', revision);
  if (held !== 1 || (behind !== 0 && behind !== 1)) {
    out('::error::git could not compare main with this commit: nothing was pushed');
    return 1;
  }
  if (behind === 1) {
    const extra = git(['log', '--oneline', `${revision}..origin/main`]).stdout.trim();
    out(
      `::error::main has commits that develop's ${short} lacks, so it cannot be fast-forwarded: ${extra.split('\n').join('; ')}. ` +
        'Only the job promote pushes main (docs/ci.md § From develop to main): merge main into develop by a pull request, ' +
        'and find out what pushed main.',
    );
    return 1;
  }
  const count = git(['rev-list', '--count', `origin/main..${revision}`]).stdout.trim();
  const pushed = git(['push', 'origin', `${revision}:refs/heads/main`]);
  if (pushed.status !== 0) {
    out(`::error::the push of ${short} to main failed: see git's message above`);
    return 1;
  }
  out(`main fast-forwarded to ${short} (${count} commit(s))`);
  summary(
    `### main fast-forwarded to \`${short}\`\n\n${count} commit(s) of develop, every check passed. The run on main deploys them.\n`,
  );
  return 0;
}

/** @returns {Deps} */
export const realDeps = () => ({
  git: (args) => {
    const ran = spawnSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
    return { status: ran.status, stdout: ran.stdout ?? '' };
  },
  out: (line) => console.log(line),
  summary: (text) => {
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  },
});

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2), realDeps());
