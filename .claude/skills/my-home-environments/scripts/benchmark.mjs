import { mkdir, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  exitCode,
  jobRecord,
  measurePath,
  overRun,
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
const base = siteBase();
const host = new URL(base).host;
const limit = runLimitSeconds(LIMITS, options, slowFactor());
const out = path.resolve(options.out);

async function signedIn(browser) {
  const context = await browser.newContext(DEVICES[options.device]);
  await context.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).host !== host) return route.continue();
    if (answeredInfrastructure(route, host)) return;
    if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
    return route.continue({ headers: { ...request.headers(), authorization: `Bearer ${token}` } });
  });
  return context;
}

async function measureOnce(browser, run, homeId) {
  const context = await signedIn(browser);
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
    console.log(`run   ${run} of ${options.runs}: ${seconds.toFixed(1)} s`);
    await context.close().catch(() => {});
  }
}

async function main() {
  await mkdir(out, { recursive: true });
  const [home] = (await apiOf(base)('GET', '/api/homes')).items ?? [];
  if (!home) throw new Error('the environment has no home');
  const browser = await launch();
  const runs = [];
  const reference = {};
  try {
    reference.before = await referenceFrames(browser);
    for (let run = 1; run <= options.runs; run++) {
      const started = performance.now();
      const result = await measureOnce(browser, run, home.id);
      const seconds = (performance.now() - started) / 1000;
      if (result.table !== undefined)
        await writeFile(path.join(out, `run-${run}.md`), `${result.table}\n`);
      if (result.data !== undefined)
        await writeFile(path.join(out, `run-${run}.json`), `${result.data}\n`);
      const record = runRecord(run, options.scenes, { ...result, seconds });
      for (const problem of record.problems) console.log(`FAIL  run ${run}: ${problem}`);
      runs.push(record);
    }
    reference.after = await referenceFrames(browser);
  } finally {
    await browser.close();
  }
  await writeFile(
    path.join(out, 'reference.json'),
    `${JSON.stringify({ ...reference, ...referenceOf(reference) }, null, 2)}\n`,
  );
  const job = jobRecord({ options, runs, reference });
  await writeFile(path.join(out, 'job.json'), `${JSON.stringify(job, null, 2)}\n`);
  console.log(
    `${job.ok ? 'ok   ' : 'FAIL '} ${options.job}: ${runs.filter((r) => r.complete).length} of ${options.runs} runs complete, in ${out}`,
  );
  return exitCode(job);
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
