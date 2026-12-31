import { mkdir, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { BASE_DIR, BASE_RECORD } from './benchmark-compare.mjs';
import {
  exchangeToken,
  exitCode,
  jobRecord,
  measurePath,
  overRun,
  pairOrder,
  parseBenchmarkArgs,
  referenceOf,
  runLimitSeconds,
  runRecord,
  USAGE,
} from './benchmark-job.mjs';
import { launch } from './browser.mjs';
import { answeredInfrastructure } from './infrastructure.mjs';
import { apiOf } from './live-feed-check.mjs';
import { DEVICES, VIEWER_TIME, viewerPage } from './perf-plan.mjs';
import { referenceFrames } from './reference.mjs';
import { siteBase } from './site-base.mjs';
import { slowFactor, TIMEOUT } from './timeouts.mjs';

const LIMITS = JSON.parse(readFileSync(new URL('benchmark-limits.json', import.meta.url), 'utf8'));
const DONE = '[data-measure=done]';
const REFUSED = '[data-measure=refused]';

const asked = process.argv.slice(2);
if (asked.includes('--help') || asked.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}

let options;
try {
  options = parseBenchmarkArgs(asked);
} catch (error) {
  console.error(`benchmark: ${error.message}\n\n${USAGE}`);
  process.exit(2);
}

const { SITE_TOKEN: token = '' } = process.env;
const site = siteBase();
const limit = runLimitSeconds(LIMITS, options, slowFactor());
const out = path.resolve(options.out);

async function signedIn(browser, host, siteToken) {
  const context = await browser.newContext(DEVICES[options.device]);
  await context.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).host !== host) return route.continue();
    if (answeredInfrastructure(route, host)) return;
    if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
    return route.continue({
      headers: { ...request.headers(), authorization: `Bearer ${siteToken}` },
    });
  });
  return context;
}

async function measureOnce(browser, run, { base, host, token: siteToken, homeId, label }) {
  const context = await signedIn(browser, host, siteToken);
  const page = await viewerPage(context, VIEWER_TIME);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const started = performance.now();
  const left = () => Math.max(1, Math.round(limit * 1000 - (performance.now() - started)));
  try {
    await page.goto(new URL(measurePath(options, homeId), base).href, {
      timeout: Math.min(TIMEOUT.PAGE, left()),
    });
    await page.locator(`${DONE}, ${REFUSED}`).waitFor({ timeout: left() });
    if (await page.locator(REFUSED).count())
      return {
        failure: `the page refused: ${await page.getByRole('status').textContent()}`,
        errors,
      };
    return {
      table: await page.locator(`${DONE} textarea[name=table]`).inputValue(),
      data: await page.locator(`${DONE} textarea[name=data]`).inputValue(),
      errors,
    };
  } catch (error) {
    if (error.name === 'TimeoutError' && left() <= 1) {
      const status = await page
        .getByRole('status')
        .textContent({ timeout: TIMEOUT.ANSWER })
        .catch(() => '');
      return { failure: overRun(run, options, limit, status?.trim()), errors };
    }
    return { failure: `the page did not load or finish: ${error.message.split('\n')[0]}`, errors };
  } finally {
    const seconds = (performance.now() - started) / 1000;
    console.log(`run   ${run} of ${options.runs}${label}: ${seconds.toFixed(1)} s`);
    await context.close().catch(() => {});
  }
}

async function sideOf(base, siteToken, dir, label) {
  const authorization = `Bearer ${siteToken}`;
  const [home] = (await apiOf(base)('GET', '/api/homes', undefined, { authorization })).items ?? [];
  if (!home) throw new Error(`the site ${base} has no home`);
  await mkdir(dir, { recursive: true });
  return {
    base,
    host: new URL(base).host,
    token: siteToken,
    homeId: home.id,
    dir,
    label,
    runs: [],
  };
}

async function measured(browser, run, side) {
  const started = performance.now();
  const result = await measureOnce(browser, run, side);
  const seconds = (performance.now() - started) / 1000;
  if (result.table !== undefined)
    await writeFile(path.join(side.dir, `run-${run}.md`), `${result.table}\n`);
  if (result.data !== undefined)
    await writeFile(path.join(side.dir, `run-${run}.json`), `${result.data}\n`);
  const record = runRecord(run, options.scenes, { ...result, seconds });
  for (const problem of record.problems) console.log(`FAIL  run ${run}${side.label}: ${problem}`);
  side.runs.push(record);
}

async function main() {
  const head = await sideOf(site, token, out, '');
  const base = options.baseSite
    ? await sideOf(
        options.baseSite,
        await exchangeToken(options.baseSite, process.env.GH_TOKEN),
        path.join(out, BASE_DIR),
        ' (base)',
      )
    : undefined;
  const browser = await launch();
  const reference = {};
  try {
    reference.before = await referenceFrames(browser);
    for (let run = 1; run <= options.runs; run++)
      for (const side of base ? pairOrder(run) : ['head'])
        await measured(browser, run, side === 'base' ? base : head);
    reference.after = await referenceFrames(browser);
  } finally {
    await browser.close();
  }
  await writeFile(
    path.join(out, 'reference.json'),
    `${JSON.stringify({ ...reference, ...referenceOf(reference) }, null, 2)}\n`,
  );
  const job = jobRecord({ options, runs: head.runs, reference });
  await writeFile(path.join(out, 'job.json'), `${JSON.stringify(job, null, 2)}\n`);
  const baseJob = base && jobRecord({ options, runs: base.runs, reference });
  if (baseJob)
    await writeFile(path.join(out, BASE_RECORD), `${JSON.stringify(baseJob, null, 2)}\n`);
  for (const [record, measuredSide] of [
    [job, head],
    [baseJob, base],
  ])
    if (record && measuredSide)
      console.log(
        `${record.ok ? 'ok   ' : 'FAIL '} ${options.job}${measuredSide.label}: ${measuredSide.runs.filter((run) => run.complete).length} of ${options.runs} runs complete, in ${out}`,
      );
  return exitCode(baseJob && !baseJob.ok ? baseJob : job);
}

try {
  process.exitCode = await main();
} catch (error) {
  console.log(`FAILED: ${error.message}`);
  await writeFile(
    path.join(out, 'job.json'),
    `${JSON.stringify(jobRecord({ options, runs: [], reference: {}, problems: [error.message] }), null, 2)}\n`,
  ).catch(() => {});
  process.exitCode = 1;
}
