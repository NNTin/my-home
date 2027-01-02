import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LiveResponse } from '@my-home/shared';
import { all, has, last, parseOptions } from '../args';
import { parseAnswer } from '../client/api';
import { heavy, spawnInherit, type SpawnToFile, spawnToFile } from '../client/tool';
import { ensurePlaywright, type PlaywrightDeps } from '../browser/playwright';
import { parseEnvironment } from '../environment';
import { CheckError, type Command, EXIT, type Io, UsageError } from '../exit';
import { Baseline, BASELINE_FILE, mergedBaseline } from '../visual-diff/baseline';
import {
  browserOf,
  Manifest,
  screenshotErrors,
  seconds,
  shotAt,
  timeLines,
  viewArgs,
  VIEWS,
  viewsOf,
} from '../visual-diff/views';
import { type Connect, connector } from './context';
import { SCRIPTS } from './screenshot';
import { REPO } from './smoke';

const USAGE = `visual-diff.sh <staging|production> shoot --out DIR [--only VIEW]... [--shard I/N]
visual-diff.sh compare [--common] [--report] DIR_A DIR_B
visual-diff.sh baseline [--out FILE] DIR...

Pixel-exact visual regression of the 3D view, read-only. \`shoot\` takes canvas-only screenshots
(screenshot.sh --canvas) of a fixed set of views and writes DIR/<view>.png plus DIR/manifest.json (deployed
commit, view arguments). With VISUAL_DIFF_VIEWS=all-tiers it also shoots each view pinned to the fast tier in the
beautiful tier (souterrain-beautiful, ..., walk-beautiful), as the nightly does. \`--only\` shoots just the named views, \`--shard I/N\` one shard of them (parts.mjs). Desktop 1440x900: default, the cutaway to each
level, the default view orbited 180 degrees, a steep view; phone 390x844: default. Those pin ?quality=fast.
The tiers (docs/design/realistic-render.md §11.3): default-beautiful (desktop) and phone-auto (the refined
frame). The named views (§7.1), each in fast and in beautiful: cutaway-fast and cutaway-beautiful
(?view=cutaway), section-fast and section-beautiful (?view=section, looking north through the middle),
eye-fast and eye-beautiful (?view=eye in the kitchen, or the first room of a home without
one). interior-beautiful is eye-beautiful with the Interior preset (?preset=interior), its lamps and
windows baked. walk-fast is eye level in the first room of walk mode. person-ada is Ada's page (/catalog/people/ada) at the idle clip's first frame, where the goggles are judged. All of these turn stepping down off
(?stepdown=off): a software renderer is slow, and the tier asked for must be the tier shot. Every shot waits
for the settled frame. Every shot runs with SCREENSHOT_STORED=none: the image store lists nothing, its files answer
404 and the photo requests are empty, as on a preview, so staging draws what the preview draws.
The deployed commit is read before and after: a deploy in between fails the shoot (exit 1), shoot again.
\`compare\` reports per view whether the PNGs are identical (sha256) or how many pixels differ, and writes
DIR_B/diff-<view>.png for those (differing pixels red over a faded copy of A). With --common it compares the
views both shot and names the others (the nightly compares a night with the last green one this way). With --report
differing views are reported, not failed: exit 0 unless the comparison itself fails. Shoots that cannot be compared
are no failure of it: a manifest that is missing or of another shape (a shoot from before the manifest named its
browser), or two browsers, print "not comparable: <why>" and exit 0. The diff runs in headless
Chromium, so no npm package is needed. Exit 0 all identical, 5 some differ, 1 on an error, 2 on usage errors.
\`baseline\` writes the known-good hashes (default FILE: ${BASELINE_FILE}) from the manifests of shoots, e.g. every
shard's first/ of a pull request's artifact (gh run download <run> -n visual-diff-<commit>): the views shot replace
theirs, the others are kept; a shoot in another browser replaces the whole baseline and needs every view. The
manifests hold hashes only: no screenshot is committed. A new view enters it as "pending": judged views report it without failing, and the next baseline sets its hash. staging-checks.sh judges every shot against it.`;

export interface VisualDiffDeps extends PlaywrightDeps {
  readonly connect: Connect;
  readonly spawnToFile: SpawnToFile;
  readonly scripts: string;
  readonly now: () => Date;
  readonly clock: () => number;
}

export function processVisualDiffDeps(): VisualDiffDeps {
  return {
    connect: connector(),
    spawn: spawnInherit,
    spawnToFile,
    warn: (message) => process.stderr.write(`${message}\n`),
    env: process.env,
    scripts: SCRIPTS,
    now: () => new Date(),
    clock: () => performance.now(),
  };
}

async function captured(
  spawn: SpawnToFile,
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): Promise<{ code: number; text: string }> {
  const dir = await mkdtemp(path.join(tmpdir(), 'visual-diff-'));
  try {
    const log = path.join(dir, 'log');
    const code = await spawn(command, args, env, log);
    return { code, text: existsSync(log) ? await readFile(log, 'utf8') : '' };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function shoot(deps: VisualDiffDeps, envArg: string, rest: readonly string[], io: Io) {
  const site = parseEnvironment(envArg, ['staging', 'production', 'preview'], deps.env);
  const options = parseOptions(rest, { out: 'value', only: 'value', shard: 'value' });
  if (options.positionals.length) throw new UsageError(`unexpected '${options.positionals[0]}'`);
  const outArg = last(options, 'out');
  if (!outArg) throw new UsageError('shoot needs --out DIR');
  const out = path.resolve(outArg);
  await mkdir(out, { recursive: true });
  const only = all(options, 'only');
  for (const view of only) viewArgs(view);
  let selected: string[] = only.length ? only : [...viewsOf(deps.env.VISUAL_DIFF_VIEWS)];
  const shard = last(options, 'shard');
  if (shard !== undefined) {
    const total = selected.length;
    const picked = await captured(
      deps.spawnToFile,
      'node',
      [path.join(deps.scripts, 'parts.mjs'), 'shard', 'visual-diff', shard, ...selected],
      deps.env,
    );
    if (picked.code !== 0) throw new UsageError('--shard must be I/N with 1 <= I <= N');
    selected = picked.text.split('\n').filter(Boolean);
    if (!selected.length) throw new CheckError(`shard ${shard} has no view`);
    io.out(
      `shard  visual-diff ${shard}: ${selected.length} of ${total} parts: ${selected.join(', ')}\n`,
    );
  }

  const api = deps.connect(site);
  const commit = async () => {
    const live = parseAnswer(
      '/api/health/live',
      (await api.send('GET', '/api/health/live')).body,
      LiveResponse,
    );
    return live.value.commit ?? '';
  };
  const before = await commit();
  if (!before) throw new CheckError(`no commit from /api/health/live on ${site.env}`);
  io.out(`shooting ${selected.length} views of ${site.env} at commit ${before} into ${out}\n`);
  const views: Manifest['views'] = [];
  let browser = '';
  for (const view of selected) {
    const args = viewArgs(view);
    const start = deps.clock();
    const png = path.join(out, `${view}.png`);
    const shot = await captured(
      deps.spawnToFile,
      path.join(deps.scripts, 'screenshot.sh'),
      [site.env, '--canvas', '--out', png, ...args],
      { ...deps.env, SCREENSHOT_STORED: 'none' },
    );
    if (shot.code !== 0) throw new CheckError(`screenshot of ${view} failed: ${shot.text.trim()}`);
    const ran = browserOf(shot.text);
    if (!ran) throw new CheckError(`screenshot of ${view} printed no 'browser' line`);
    if (browser && ran !== browser)
      throw new CheckError(`${view} ran ${ran}, the views before it ${browser}`);
    browser = ran;
    const errors = screenshotErrors(shot.text);
    if (errors !== null)
      io.err(`visual-diff.sh: ${view} logged errors:\n${errors ? `${errors}\n` : ''}`);
    const sha256 = createHash('sha256')
      .update(await readFile(png))
      .digest('hex');
    views.push({ view, args, sha256 });
    io.out(`  ${view}\ntime  ${view} ${seconds(start, deps.clock())} s\n`);
    for (const line of timeLines(shot.text, view)) io.out(`${line}\n`);
  }
  const after = await commit();
  if (before !== after) {
    throw new CheckError(
      `${site.env} changed from ${before} to ${after} during the shoot; shoot again`,
    );
  }
  const manifest: Manifest = {
    env: site.env,
    commit: before,
    shotAt: shotAt(deps.now()),
    browser,
    views,
  };
  await writeFile(path.join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  io.out(`manifest ${path.join(out, 'manifest.json')}\n`);
  return 'ok' as const;
}

async function readManifest(dir: string): Promise<Manifest> {
  const file = path.join(dir, 'manifest.json');
  if (!existsSync(file))
    throw new CheckError(`${dir} has no manifest.json: both directories need one (shoot first)`);
  return parseAnswer(file, await readFile(file, 'utf8'), Manifest).value;
}

const NOT_COMPARABLE = 'nothing is compared, and nothing fails';

async function compare(deps: VisualDiffDeps, given: readonly string[], io: Io) {
  const options = parseOptions(given, { common: 'flag', report: 'flag' });
  const dirs = options.positionals;
  const [a, b] = dirs;
  if (dirs.length !== 2 || !a || !b) throw new UsageError('compare takes two directories');
  const report = has(options, 'report');
  let manifests: [Manifest, Manifest];
  try {
    manifests = [await readManifest(a), await readManifest(b)];
  } catch (error) {
    if (!report || !(error instanceof CheckError)) throw error;
    io.out(`not comparable: ${error.message}: ${NOT_COMPARABLE}\n`);
    return 'ok' as const;
  }
  const [first, second] = manifests;
  io.out(
    `A: ${first.env} ${first.commit} (${first.shotAt})\nB: ${second.env} ${second.commit} (${second.shotAt})\n`,
  );
  if (report && first.browser !== second.browser) {
    io.out(
      `not comparable: A was shot in ${first.browser}, B in ${second.browser}, and two browsers draw no pixel alike: ${NOT_COMPARABLE}\n`,
    );
    return 'ok' as const;
  }
  const inB = new Set(second.views.map(({ view }) => view));
  const inA = new Set(first.views.map(({ view }) => view));
  const common = has(options, 'common');
  if (common) {
    for (const view of inA) if (!inB.has(view)) io.out(`only in A: ${view}\n`);
    for (const view of inB) if (!inA.has(view)) io.out(`only in B: ${view}\n`);
  }
  const views = first.views.filter(({ view }) => !common || inB.has(view));
  if (!views.length) {
    io.out('no view in both\n');
    return 'ok' as const;
  }
  const pairs = views.map(({ view }) => {
    const pair = {
      view,
      a: path.join(a, `${view}.png`),
      b: path.join(b, `${view}.png`),
      diff: path.join(b, `diff-${view}.png`),
    };
    if (!existsSync(pair.a) || !existsSync(pair.b))
      throw new CheckError(`${view}.png is missing in ${a} or ${b}`);
    return pair;
  });
  await ensurePlaywright(deps);
  const env = { ...deps.env };
  const [program = 'node', ...args] = heavy(
    ['node', path.join(deps.scripts, 'visual-diff.mjs'), JSON.stringify(pairs)],
    env,
  );
  const code = await deps.spawn(program, args, env);
  if (code !== EXIT.differs || !report) return { code };
  io.out('reported only: the views that differ do not fail this comparison\n');
  return 'ok' as const;
}

async function baseline(given: readonly string[], io: Io) {
  const options = parseOptions(given, { out: 'value' });
  const dirs = options.positionals;
  if (!dirs.length) throw new UsageError('baseline takes the directories of one or more shoots');
  const file = path.resolve(last(options, 'out') ?? path.join(REPO, BASELINE_FILE));
  const current = existsSync(file)
    ? parseAnswer(file, await readFile(file, 'utf8'), Baseline).value
    : null;
  const shots = await Promise.all(dirs.map(readManifest));
  let next: Baseline;
  try {
    next = mergedBaseline(current, shots, VIEWS);
  } catch (error) {
    throw new CheckError(error instanceof Error ? error.message : String(error));
  }
  await writeFile(file, `${JSON.stringify(next, null, 2)}\n`);
  const changed = VIEWS.filter((view) => current?.views[view] !== next.views[view]);
  io.out(
    `baseline ${file}: ${next.browser}; ${changed.length ? `changed: ${changed.join(', ')}` : 'unchanged'}\n`,
  );
  return 'ok' as const;
}

export function visualDiff(deps: () => VisualDiffDeps = processVisualDiffDeps): Command {
  return {
    name: 'visual-diff.sh',
    usage: USAGE,
    async main(args, io) {
      const [first, second, ...rest] = args;
      if (first === 'compare') return compare(deps(), args.slice(1), io);
      if (first === 'baseline') return baseline(args.slice(1), io);
      if (second !== 'shoot' || first === undefined)
        throw new UsageError('compare, baseline, or <env> shoot');
      return shoot(deps(), first, rest, io);
    },
  };
}
