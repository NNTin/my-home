// @ts-check
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BASELINE, BRANCH } from './baseline-pr.mjs';

export const REQUIRED = ['check', 'test-postgres', 'docker', 'chart', 'mutation-result'];
export const PASSING = ['success', 'skipped', 'neutral'];
export const HOLD = 'baseline-hold';
export const MARKER = 'Held by the job `auto-merge`';

export const USAGE = `baseline-merge.mjs [<head sha>] [--dry-run]

After a run of the workflow "Pull request" or "codeql" completed on ${BRANCH} (docs/ci.md § A pull request that changes
views), or by hand without <head sha>. It reads the open pull request from ${BRANCH} into develop and merges it
(gh pr merge --squash --match-head-commit) with the GitHub App's token GH_TOKEN, whose push starts develop's run,
when all of this holds:
- it is the App's (SLUG): opened by "SLUG[bot]" from this repository into develop, every commit authored by it;
- it changes ${BASELINE} alone, at most one line per view and the browser line each way, and the file still
  holds only "browser" (a Chromium version) and "views" (a name and a sha256 each);
- the newest check run of each name on its head (a newer run of the same name supersedes an older one) completed as ${PASSING.join(', ')}, and ${REQUIRED.join(', ')} succeeded;
- it is not flapping: a commit landed on develop between the last commit that set the baseline and the commit
  whose run shot these hashes (the artifact "visual-diff-<sha>" its description names). Otherwise nothing
  explains the change: it labels the pull request ${HOLD} and comments once per head ("${MARKER}").
A head that moved on, a check still running or one that failed: it merges nothing, the next run decides.
RUN_TOKEN (the run's own token) reads GITHUB_REPOSITORY. --dry-run reads and says, and changes nothing.
Exit 0 merged, held or nothing to do, 1 the pull request is not the App's baseline or a step failed, 2 on usage
errors.`;

const SHA = /^[0-9a-f]{40}$/;
const VIEW = /^[a-z0-9-]+$/;
const HASH = /^[0-9a-f]{64}$/;
const BROWSER = /^chromium \S+$/;

/**
 * @typedef {{ status: number | null, stdout: string }} Ran
 * @typedef {{ login?: string, type?: string } | null | undefined} User
 * @typedef {{
 *   number: number, title?: string, body?: string | null, user?: User,
 *   head: { sha: string, ref: string, repo?: { full_name?: string } | null },
 *   base: { ref: string, sha: string }, labels?: { name: string }[],
 * }} Pull
 * @typedef {{ filename: string, status: string, additions: number, deletions: number }} File
 * @typedef {{
 *   name: string, status: string, conclusion: string | null, id?: number, started_at?: string | null,
 * }} CheckRun
 * @typedef {{
 *   api: (path: string) => unknown,
 *   gh: (args: string[]) => Ran,
 *   env: { SLUG?: string | undefined, GITHUB_REPOSITORY?: string | undefined },
 *   out: (line: string) => void,
 *   summary: (text: string) => void,
 * }} Deps
 */

/**
 * @param {unknown} text
 * @returns {{ browser: string, views: Record<string, string> } | string}
 */
export function baselineOf(text) {
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(String(text));
  } catch {
    return 'is no JSON';
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return 'is no object';
  const file = /** @type {Record<string, unknown>} */ (parsed);
  const keys = Object.keys(file).sort().join(',');
  if (keys !== 'browser,views') return `holds ${keys || 'nothing'}, not browser and views`;
  if (typeof file.browser !== 'string' || !BROWSER.test(file.browser))
    return `names the browser "${String(file.browser)}", not "chromium <version>"`;
  const views = file.views;
  if (!views || typeof views !== 'object' || Array.isArray(views)) return 'has no views';
  const entries = Object.entries(views);
  if (!entries.length) return 'has no views';
  for (const [view, hash] of entries)
    if (!VIEW.test(view) || typeof hash !== 'string' || !HASH.test(hash))
      return `has the view "${view}" without a sha256`;
  return { browser: file.browser, views: /** @type {Record<string, string>} */ (views) };
}

/**
 * @typedef {{ pull: Pull, slug: string, repo: string, commits: { author?: User }[], files: File[], before: unknown, after: unknown }} Given
 */

/** @param {Given} given */
function whoRefusals({ pull, slug, repo, commits }) {
  const bot = `${slug}[bot]`;
  const others = commits.filter((commit) => commit.author?.login !== bot);
  return [
    pull.user?.login === bot && pull.user?.type === 'Bot'
      ? ''
      : `it is opened by ${pull.user?.login ?? 'nobody'} (${pull.user?.type ?? 'no type'}), not the App ${bot}`,
    pull.head.ref === BRANCH ? '' : `its branch is ${pull.head.ref}, not ${BRANCH}`,
    pull.head.repo?.full_name === repo ? '' : `its branch is not in ${repo}`,
    pull.base.ref === 'develop' ? '' : `it goes into ${pull.base.ref}, not develop`,
    commits.length && !others.length
      ? ''
      : `${others.length || 'none'} of its commits are not authored by ${bot}`,
  ];
}

/** @param {{ views: Record<string, string> }} baseline */
const mostLines = (baseline) => Object.keys(baseline.views).length + 1;

/** @param {Given} given */
function fileRefusals({ files, before, after }) {
  const paths = files.map((file) => file.filename);
  const alone = files.length === 1 && paths[0] === BASELINE && files[0]?.status === 'modified';
  const old = baselineOf(before);
  const now = baselineOf(after);
  const file = files[0];
  const sized =
    !file ||
    typeof old === 'string' ||
    typeof now === 'string' ||
    (file.additions <= mostLines(now) && file.deletions <= mostLines(old));
  return [
    alone ? '' : `it changes ${paths.join(', ') || 'no file'}, not ${BASELINE} alone`,
    typeof now === 'string' ? `its ${BASELINE} ${now}` : '',
    sized
      ? ''
      : `it adds ${file.additions} and removes ${file.deletions} lines, more than one per view and the browser`,
  ];
}

/**
 * @param {Given} given
 * @returns {string[]}
 */
export function refusals(given) {
  return [...whoRefusals(given), ...fileRefusals(given)].filter(Boolean);
}

/**
 * @param {CheckRun} a
 * @param {CheckRun} b
 */
const newer = (a, b) =>
  (a.started_at ?? '').localeCompare(b.started_at ?? '') || (a.id ?? 0) - (b.id ?? 0);

/**
 * @param {readonly CheckRun[]} all
 * @returns {CheckRun[]}
 */
export function newestRuns(all) {
  /** @type {Map<string, CheckRun>} */
  const newest = new Map();
  for (const run of all) {
    const known = newest.get(run.name);
    if (!known || newer(run, known) > 0) newest.set(run.name, run);
  }
  return [...newest.values()];
}

/**
 * @param {readonly CheckRun[]} all
 * @returns {{ waiting: string[], failed: string[], missing: string[] }}
 */
export function greenness(all) {
  const runs = newestRuns(all);
  const waiting = runs.filter((run) => run.status !== 'completed').map((run) => run.name);
  const failed = runs
    .filter((run) => run.status === 'completed' && !PASSING.includes(run.conclusion ?? ''))
    .map((run) => `${run.name} (${run.conclusion})`);
  const missing = REQUIRED.filter(
    (name) => !runs.some((run) => run.name === name && run.conclusion === 'success'),
  );
  return { waiting, failed, missing };
}

/** @param {string | null | undefined} body */
export function revisionOf(body) {
  return /visual-diff-([0-9a-f]{40})/.exec(body ?? '')?.[1] ?? null;
}

/**
 * @param {string} head
 * @param {string} last
 * @param {string} revision
 */
export function holdComment(head, last, revision) {
  return [
    `Not merged: nothing landed on \`develop\` between \`${last.slice(0, 7)}\`, the last commit that set the baseline, and \`${revision.slice(0, 7)}\`, whose run shot these hashes. The same commit drew these views differently in two runs, so the renders are not deterministic. Find out why before merging this by hand.`,
    '',
    `${MARKER} at \`${head}\` (\`tools/ci/baseline-merge.mjs\`)`,
    '',
  ].join('\n');
}

/**
 * @param {string} repo
 * @param {Pull} pull
 * @param {{ head: string, last: string, revision: string }} at
 * @param {Pick<Deps, 'api' | 'gh' | 'out'>} deps
 * @param {boolean} dry
 */
function hold(repo, pull, { head, last, revision }, { api, gh, out }, dry) {
  const said = /** @type {{ body?: string }[] | null} */ (
    api(`repos/${repo}/issues/${pull.number}/comments?per_page=100`)
  );
  if (said === null) {
    out(`::error::the comments of #${pull.number} could not be read`);
    return 1;
  }
  const commented = said.some((comment) =>
    (comment.body ?? '').includes(`${MARKER} at \`${head}\``),
  );
  const labelled = (pull.labels ?? []).some((label) => label.name === HOLD);
  out(
    `::warning::#${pull.number} is held: nothing landed on develop between ${last.slice(0, 7)} and ${revision.slice(0, 7)}`,
  );
  if (dry) {
    out(
      `dry run: would ${labelled ? 'keep' : 'add'} ${HOLD} and ${commented ? 'not comment again' : 'comment'}`,
    );
    return 0;
  }
  if (!labelled) {
    const made = gh([
      'label',
      'create',
      HOLD,
      '--force',
      '--color',
      'b60205',
      '--description',
      'The visual baseline is not merged on its own: see the comment of auto-merge',
    ]);
    if (
      made.status !== 0 ||
      gh(['pr', 'edit', String(pull.number), '--add-label', HOLD]).status !== 0
    ) {
      out(`::error::${HOLD} could not be added to #${pull.number}`);
      return 1;
    }
  }
  if (
    !commented &&
    gh(['pr', 'comment', String(pull.number), '--body', holdComment(head, last, revision)])
      .status !== 0
  ) {
    out(`::error::the comment on #${pull.number} failed`);
    return 1;
  }
  return 0;
}

/**
 * @param {string[]} args
 * @param {Deps['env']} env
 */
function options(args, env) {
  const dry = args.includes('--dry-run');
  const [given, ...extra] = args.filter((arg) => arg !== '--dry-run');
  const repo = env.GITHUB_REPOSITORY ?? '';
  const slug = env.SLUG ?? '';
  const valid =
    !extra.length &&
    (given === undefined || SHA.test(given)) &&
    /^[\w.-]+\/[\w.-]+$/.test(repo) &&
    Boolean(slug);
  return valid ? { dry, given, repo, slug } : null;
}

/**
 * @param {string} repo
 * @param {string | undefined} given
 * @param {Pick<Deps, 'api' | 'out'>} deps
 * @returns {Pull | number}
 */
function openPull(repo, given, { api, out }) {
  const open = /** @type {Pull[] | null} */ (
    api(`repos/${repo}/pulls?state=open&base=develop&head=${repo.split('/')[0]}:${BRANCH}`)
  );
  if (open === null) {
    out('::error::the open pull requests could not be listed');
    return 1;
  }
  const pull = open[0];
  if (!pull) {
    out(`no open pull request from ${BRANCH}: nothing to merge`);
    return 0;
  }
  if (given && given !== pull.head.sha) {
    out(
      `#${pull.number} is at ${pull.head.sha.slice(0, 7)} now, not ${given.slice(0, 7)}: the run of its new head decides`,
    );
    return 0;
  }
  return pull;
}

/**
 * @param {{ repo: string, slug: string, pull: Pull }} at
 * @param {Pick<Deps, 'api' | 'out'>} deps
 * @returns {string | number}
 */
function qualified({ repo, slug, pull }, { api, out }) {
  const read = (/** @type {string} */ ref) => {
    const got = /** @type {{ content?: string } | null} */ (
      api(`repos/${repo}/contents/${BASELINE}?ref=${ref}`)
    );
    return got?.content ? Buffer.from(got.content, 'base64').toString('utf8') : null;
  };
  const commits = /** @type {{ author?: User }[] | null} */ (
    api(`repos/${repo}/pulls/${pull.number}/commits?per_page=100`)
  );
  const files = /** @type {File[] | null} */ (
    api(`repos/${repo}/pulls/${pull.number}/files?per_page=100`)
  );
  if (commits === null || files === null) {
    out(`::error::the commits or files of #${pull.number} could not be read`);
    return 1;
  }
  const why = refusals({
    pull,
    slug,
    repo,
    commits,
    files,
    before: read(pull.base.sha),
    after: read(pull.head.sha),
  });
  const revision = revisionOf(pull.body);
  if (!revision) why.push('its description names no visual-diff-<sha> artifact');
  for (const reason of why) out(`::error::#${pull.number} is not merged: ${reason}`);
  return revision && !why.length ? revision : 1;
}

/**
 * @param {string} repo
 * @param {Pull} pull
 * @param {Pick<Deps, 'api' | 'out'>} deps
 * @returns {number | null}
 */
function notGreen(repo, pull, { api, out }) {
  const checks = /** @type {{ check_runs?: CheckRun[] } | null} */ (
    api(`repos/${repo}/commits/${pull.head.sha}/check-runs?per_page=100`)
  );
  if (!checks?.check_runs) {
    out(`::error::the check runs of ${pull.head.sha.slice(0, 7)} could not be read`);
    return 1;
  }
  const { waiting, failed, missing } = greenness(checks.check_runs);
  if (waiting.length || failed.length) {
    const said = [...waiting.map((name) => `${name} runs`), ...failed].join(', ');
    out(`#${pull.number} is not green yet: ${said}; the next run decides`);
    return 0;
  }
  if (missing.length) {
    out(`::error::#${pull.number} lacks a passed ${missing.join(', ')}: not merged`);
    return 1;
  }
  return null;
}

/**
 * @param {string} repo
 * @param {string} revision
 * @param {Pick<Deps, 'api' | 'out'>} deps
 * @returns {{ last: string, ahead: number } | null}
 */
function sinceLastBaseline(repo, revision, { api, out }) {
  const lastSet = /** @type {{ sha: string }[] | null} */ (
    api(`repos/${repo}/commits?sha=${revision}&path=${encodeURIComponent(BASELINE)}&per_page=1`)
  );
  const last = lastSet?.[0]?.sha;
  const between = last
    ? /** @type {{ ahead_by?: number } | null} */ (
        api(`repos/${repo}/compare/${last}...${revision}`)
      )
    : null;
  if (!last || typeof between?.ahead_by !== 'number') {
    out(`::error::the commits of develop up to ${revision.slice(0, 7)} could not be compared`);
    return null;
  }
  return { last, ahead: between.ahead_by };
}

/**
 * @param {Pull} pull
 * @param {string} note
 * @param {Pick<Deps, 'gh' | 'out' | 'summary'>} deps
 */
function merge(pull, note, { gh, out, summary }) {
  const head = pull.head.sha;
  if ((pull.labels ?? []).some((label) => label.name === HOLD))
    gh(['pr', 'edit', String(pull.number), '--remove-label', HOLD]);
  const merged = gh(['pr', 'merge', String(pull.number), '--squash', '--match-head-commit', head]);
  if (merged.status !== 0) {
    out(`::error::#${pull.number} could not be merged: see the message above`);
    return 1;
  }
  out(`merged #${pull.number} at ${head.slice(0, 7)}: ${note}`);
  summary(
    `### The visual baseline merged itself\n\n#${pull.number} at \`${head.slice(0, 7)}\`: ${note}.\n`,
  );
  return 0;
}

/**
 * @param {string[]} args
 * @param {Deps} deps
 */
export function main(args, deps) {
  const { out } = deps;
  const given = options(args, deps.env);
  if (!given) {
    out(`::error::usage: ${USAGE}`);
    return 2;
  }
  const { dry, repo, slug } = given;
  const pull = openPull(repo, given.given, deps);
  if (typeof pull === 'number') return pull;
  const revision = qualified({ repo, slug, pull }, deps);
  if (typeof revision === 'number') return revision;
  const stop = notGreen(repo, pull, deps);
  if (stop !== null) return stop;
  const since = sinceLastBaseline(repo, revision, deps);
  if (!since) return 1;
  if (since.ahead === 0)
    return hold(repo, pull, { head: pull.head.sha, last: since.last, revision }, deps, dry);
  const note = `${since.ahead} commit(s) of develop after ${since.last.slice(0, 7)} up to ${revision.slice(0, 7)}`;
  if (dry) {
    out(`dry run: would merge #${pull.number} at ${pull.head.sha.slice(0, 7)} (${note})`);
    return 0;
  }
  return merge(pull, note, deps);
}

/** @returns {Deps} */
export const realDeps = () => ({
  api: (path) => {
    const ran = spawnSync('gh', ['api', path], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
      maxBuffer: 1 << 26,
      env: process.env.RUN_TOKEN
        ? { ...process.env, GH_TOKEN: process.env.RUN_TOKEN }
        : process.env,
    });
    if (ran.status !== 0) return null;
    try {
      return JSON.parse(ran.stdout);
    } catch {
      return null;
    }
  },
  gh: (args) => {
    const ran = spawnSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
    if (ran.stdout) console.log(ran.stdout.trim());
    return { status: ran.status, stdout: ran.stdout ?? '' };
  },
  env: { SLUG: process.env.SLUG, GITHUB_REPOSITORY: process.env.GITHUB_REPOSITORY },
  out: (line) => console.log(line),
  summary: (text) => {
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  },
});

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2), realDeps());
