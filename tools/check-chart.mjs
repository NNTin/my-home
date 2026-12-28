// @ts-check
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { budgetIn, overBudget, upgradeRequests } from './chart-upgrade-requests.mjs';
import {
  backupJobsChecks,
  chartVersion,
  customChecks,
  defaultChecks,
  distributionChecks,
  distributionKindChecks,
  environmentChecks,
  firstFailure,
  INTERNAL,
  internalChecks,
  masksOffChecks,
  releaseChecks,
  renderReleaseChecks,
  stagingChecks,
} from './chart/contract.mjs';

export const KUBE_VERSION = '1.36.4';
export const CHART = 'charts/my-home';
export const DISTRIBUTION = 'charts/my-home-android-distribution';
/** @type {Record<string, boolean>} */
const MASKS_ON = { staging: true, production: false };

/**
 * @typedef {{ input?: string, show?: boolean, quiet?: boolean }} RunOptions
 * @typedef {{ status: number | null, stdout: string }} Ran
 * @typedef {{
 *   run: (command: string, args: readonly string[], options?: RunOptions) => Ran,
 *   has: (command: string) => boolean,
 *   read: (file: string) => string,
 *   copy: (from: string) => { dir: string, remove: () => void },
 *   out: (line: string) => void,
 *   err: (line: string) => void,
 * }} Deps
 */

class Failure extends Error {}

/**
 * @param {string} message
 * @returns {never}
 */
const fail = (message) => {
  throw new Failure(message);
};

/** @param {import('./chart/contract.mjs').Check[]} checks */
const expect = (checks) => {
  const failed = firstFailure(checks);
  if (failed !== null) fail(failed);
};

/** @param {readonly string[]} args */
const renderArgs = (args) => [
  'template',
  'my-home',
  CHART,
  '--namespace',
  'my-home',
  '--kube-version',
  KUBE_VERSION,
  '-f',
  `${CHART}/ci/values.json`,
  ...args,
];

/**
 * @param {Deps} deps
 * @param {readonly string[]} args
 */
const rendered = (deps, args = []) => {
  const ran = deps.run('helm', renderArgs(args));
  if (ran.status !== 0) fail(`the chart did not render with [${args.join(' ')}]`);
  return ran.stdout;
};

/**
 * @param {Deps} deps
 * @param {readonly string[]} args
 */
const renders = (deps, args) =>
  deps.run('helm', ['template', ...args], { quiet: true }).status === 0;

/**
 * @param {Deps} deps
 * @param {string} chart
 * @param {string} values
 */
const lint = (deps, chart, values) => {
  const args = ['lint', chart, '--strict', '--kube-version', KUBE_VERSION, '-f', values];
  if (deps.run('helm', args, { show: true }).status !== 0) fail(`helm lint ${chart} failed`);
};

/**
 * @param {Deps} deps
 * @param {string} manifests
 */
const validate = (deps, manifests) => {
  if (!deps.has('kubeconform')) return;
  const args = ['-strict', '-summary', '-kubernetes-version', KUBE_VERSION];
  if (deps.run('kubeconform', args, { input: manifests, show: true }).status !== 0)
    fail('kubeconform found an invalid manifest');
};

/**
 * @param {Deps} deps
 * @param {string} environment
 * @param {string} stamped
 */
const withinBudget = (deps, environment, stamped) => {
  const budgetFile = `${CHART}/ci/upgrade-budget.json`;
  const message = `${environment}: an upgrade asks more of the namespace than its budget in ${budgetFile}`;
  /** @type {string[]} */
  let problems;
  try {
    problems = overBudget(upgradeRequests(stamped), budgetIn(deps.read(budgetFile), environment));
  } catch (error) {
    deps.err(`chart-upgrade-requests: ${error instanceof Error ? error.message : String(error)}`);
    fail(message);
  }
  for (const line of problems) deps.err(line);
  if (problems.length > 0) fail(message);
};

/** @param {Deps} deps */
export function checkMain(deps) {
  lint(deps, CHART, `${CHART}/ci/values.json`);
  const output = rendered(deps);
  validate(deps, output);

  if (renders(deps, ['my-home', CHART])) fail('a chart without image digests rendered');
  expect(defaultChecks(output));
  const version = chartVersion(deps.read(`${CHART}/Chart.yaml`));
  for (const environment of ['staging', 'production']) {
    const stamped = rendered(deps, ['--set', `environment=${environment}`]);
    expect(environmentChecks(environment, stamped));
    expect(renderReleaseChecks(environment, stamped, version));
    expect(
      MASKS_ON[environment]
        ? internalChecks(environment, stamped, INTERNAL.masks)
        : masksOffChecks(environment, stamped),
    );
    expect(backupJobsChecks(environment, stamped));
    withinBudget(deps, environment, stamped);
    const on = [
      '--set',
      `environment=${environment}`,
      '--set',
      `masks.enabled.${environment}=true`,
    ];
    const withMasks = rendered(deps, on);
    validate(deps, withMasks);
    expect(environmentChecks(environment, withMasks));
    expect(internalChecks(environment, withMasks, INTERNAL.masks));
  }
  expect(
    backupJobsChecks(
      'production',
      rendered(deps, [
        '--set',
        'environment=production',
        '--set',
        'api.agentHqLive.production=true',
      ]),
    ),
  );
  expect(backupJobsChecks('', output));
  if (renders(deps, renderArgs(['--set', 'environment=development']).slice(1)))
    fail('an unknown environment rendered');
  expect(releaseChecks(output, version));
  expect(stagingChecks(rendered(deps, ['--set', 'database.resetOnDeploy=true']), output));
  expect(customChecks(rendered(deps, ['--set', 'homes.files={other-home.json}']), output));
  deps.out('PASS chart contract');
}

/** @param {Deps} deps */
export function checkDistribution(deps) {
  const values = `${DISTRIBUTION}/ci/values.json`;
  lint(deps, DISTRIBUTION, values);
  const ran = deps.run('helm', [
    'template',
    'android',
    DISTRIBUTION,
    '--namespace',
    'my-home',
    '--kube-version',
    KUBE_VERSION,
    '-f',
    values,
  ]);
  if (ran.status !== 0) fail('the distribution chart did not render');
  const served = ran.stdout;
  validate(deps, served);
  expect(distributionChecks(served));
  if (renders(deps, ['android', DISTRIBUTION]))
    fail('a distribution chart without environment and digest rendered');
  if (renders(deps, ['android', DISTRIBUTION, '--set', 'environment=staging']))
    fail('a distribution chart without an image digest rendered');
  if (renders(deps, ['android', DISTRIBUTION, '-f', values, '--set', 'environment=preview']))
    fail('a distribution chart for an unknown environment rendered');
  expect(distributionKindChecks(served));

  const copy = deps.copy(DISTRIBUTION);
  try {
    const chart = path.join(copy.dir, 'chart');
    const digest = `sha256:${'5'.repeat(64)}`;
    const stamp = deps.run('node', [
      'tools/android/cli.mjs',
      'stamp-chart',
      path.join(chart, 'values.yaml'),
      'production',
      digest,
    ]);
    if (stamp.status !== 0) fail('the distribution chart could not be stamped');
    const deployed = deps.run('helm', [
      'template',
      'android',
      chart,
      '--kube-version',
      KUBE_VERSION,
    ]);
    if (!deployed.stdout.includes('image: "ghcr.io/nntin/my-home-android-distribution@sha256:5555'))
      fail('a stamped distribution chart does not deploy its digest');
  } finally {
    copy.remove();
  }
  deps.out('PASS distribution chart contract');
}

/** @param {Deps} deps */
export function main(deps) {
  try {
    checkMain(deps);
    checkDistribution(deps);
    return 0;
  } catch (error) {
    if (!(error instanceof Failure)) throw error;
    deps.err(`FAIL ${error.message}`);
    return 1;
  }
}

/**
 * @param {string} root
 * @returns {Deps}
 */
export function realDeps(root) {
  return {
    run: (command, args, options = {}) => {
      const ran = spawnSync(command, [...args], {
        cwd: root,
        input: options.input,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        stdio: [
          options.input === undefined ? 'ignore' : 'pipe',
          options.show ? 'inherit' : 'pipe',
          options.quiet ? 'ignore' : 'inherit',
        ],
      });
      return { status: ran.status, stdout: ran.stdout ?? '' };
    },
    has: (command) =>
      spawnSync('sh', ['-c', `command -v ${command}`], { stdio: 'ignore' }).status === 0,
    read: (file) => readFileSync(path.join(root, file), 'utf8'),
    copy: (from) => {
      const dir = mkdtempSync(path.join(tmpdir(), 'check-chart-'));
      cpSync(path.join(root, from), path.join(dir, 'chart'), { recursive: true });
      return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
    },
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(
    realDeps(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')),
  );
