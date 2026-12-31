// @ts-check
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const USAGE = `preview-up.sh

The temporary cluster of a pull request's checks (docs/deployment.md § The preview of develop): a kind
cluster in the runner with a Postgres, and the project's chart with the images this run published, installed as
Flux installs it on staging. The chart's own hook migrates the empty database and syncs the home and its seed
from git; nothing else is in it (no photos).
The web service is on http://127.0.0.1:30080; the edge stand-in (edge-stand-in.mjs) goes in front of it.
Environment:
  REVISION                  the commit, as the chart's app version
  PREVIEW_RELEASE           the chart's version, which the api and the page state as their release
  PREVIEW_HOST              the public host, for the api's public origin
  API_DIGEST, WEB_DIGEST, RENDER_DIGEST, MASKS_DIGEST   the images of this run (sha256:…)
  REGISTRY_USER, REGISTRY_TOKEN   to pull them from ghcr.io
  PREVIEW_CLUSTER           the kind cluster's name (preview)
  PREVIEW_KIND_CONFIG       its kind config (tools/ci/preview/kind.yaml: the web service on 127.0.0.1:30080;
                            kind-base.yaml puts a second cluster, the commit a benchmark compares with, on 30081)
  PREVIEW_CHART             the chart to install (charts/my-home), such as the compared commit's own
Needs kind, kubectl, helm and python3. The cluster runs the Kubernetes the chart is written for (its
kubeVersion; the same as tools/check-chart.mjs), not whatever the runner's kind would create.
On a failure it prints the pods, their events and logs.`;

export const REQUIRED = [
  'REVISION',
  'PREVIEW_RELEASE',
  'PREVIEW_HOST',
  'API_DIGEST',
  'WEB_DIGEST',
  'RENDER_DIGEST',
  'MASKS_DIGEST',
  'REGISTRY_USER',
  'REGISTRY_TOKEN',
];

export const NAMESPACE = 'my-home';
export const PREVIEW_CPU = { api: '2', web: '1' };
export const NODE_IMAGE =
  'mirror.gcr.io/kindest/node:v1.36.4@sha256:099e049362a1526b2db71494e1947aae99bd16290d7c895f2b7ea312e3cbfaed';

/**
 * @typedef {{
 *   run: (command: string, args: readonly string[]) => number | null,
 *   capture: (command: string, args: readonly string[]) => string,
 *   copy: (from: string) => string,
 *   now: () => number,
 *   out: (line: string) => void,
 *   err: (line: string) => void,
 * }} Deps
 */

/** @typedef {[string, string[], string?]} Step */

/**
 * @param {Record<string, string | undefined>} env
 * @returns {Step[]}
 */
export function clusterSteps(env) {
  return [
    [
      'kind',
      [
        'create',
        'cluster',
        '--name',
        env.PREVIEW_CLUSTER || 'preview',
        '--image',
        NODE_IMAGE,
        '--config',
        env.PREVIEW_KIND_CONFIG || 'tools/ci/preview/kind.yaml',
        '--wait',
        '120s',
      ],
    ],
    ['kubectl', ['version'], 'cluster'],
    ['kubectl', ['create', 'namespace', NAMESPACE]],
    [
      'kubectl',
      [
        '-n',
        NAMESPACE,
        'create',
        'secret',
        'docker-registry',
        'ghcr-read',
        '--docker-server=ghcr.io',
        `--docker-username=${env.REGISTRY_USER}`,
        `--docker-password=${env.REGISTRY_TOKEN}`,
      ],
    ],
    ['kubectl', ['apply', '-f', 'tools/ci/preview/cluster.yaml']],
    [
      'kubectl',
      ['-n', NAMESPACE, 'rollout', 'status', 'deployment/postgres', '--timeout=180s'],
      'postgres',
    ],
  ];
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {string} work
 * @returns {Step[]}
 */
export function chartSteps(env, work) {
  const values = path.join(work, 'chart', 'values.yaml');
  const release = env.PREVIEW_RELEASE ?? '';
  return [
    [
      'python3',
      [
        'tools/stamp-chart-digests.py',
        env.API_DIGEST ?? '',
        env.WEB_DIGEST ?? '',
        env.RENDER_DIGEST ?? '',
        env.MASKS_DIGEST ?? '',
        values,
      ],
    ],
    ['python3', ['tools/stamp-chart-environment.py', 'staging', values]],
    [
      'helm',
      [
        'package',
        path.join(work, 'chart'),
        '--version',
        release,
        '--app-version',
        env.REVISION ?? '',
        '--destination',
        work,
      ],
    ],
    [
      'helm',
      [
        'install',
        'my-home',
        path.join(work, `my-home-${release}.tgz`),
        '--namespace',
        NAMESPACE,
        '--set',
        'imagePullSecrets[0].name=ghcr-read',
        '--set',
        `api.publicOrigin.staging=https://${env.PREVIEW_HOST}`,
        '--set',
        `api.resources.limits.cpu=${PREVIEW_CPU.api}`,
        '--set',
        `web.resources.limits.cpu=${PREVIEW_CPU.web}`,
        '--wait',
        '--timeout',
        '8m',
      ],
      'chart',
    ],
    ['kubectl', ['-n', NAMESPACE, 'get', 'pods']],
  ];
}

/**
 * @param {Deps} deps
 * @param {number} code
 */
function explain(deps, code) {
  deps.out('::group::The cluster when it failed');
  deps.out(deps.capture('kubectl', ['-n', NAMESPACE, 'get', 'pods,jobs', '-o', 'wide']));
  deps.out(
    deps
      .capture('kubectl', ['-n', NAMESPACE, 'get', 'events', '--sort-by=.lastTimestamp'])
      .split('\n')
      .slice(-41)
      .join('\n'),
  );
  deps.out(
    deps.capture('kubectl', [
      '-n',
      NAMESPACE,
      'logs',
      '--all-containers',
      '--prefix',
      '--tail=60',
      '-l',
      'app.kubernetes.io/name=my-home',
    ]),
  );
  deps.out('::endgroup::');
  deps.out(`::error::the preview's cluster did not come up (exit ${code}): see the group above`);
}

/**
 * @param {readonly string[]} args
 * @param {Record<string, string | undefined>} env
 * @param {Deps} deps
 */
export function main(args, env, deps) {
  if (args[0] === '--help') {
    deps.out(USAGE);
    return 0;
  }
  const missing = REQUIRED.find((name) => !env[name]);
  if (missing) {
    deps.err(`preview-up.sh: ${missing} is not set`);
    return 2;
  }
  const started = deps.now();
  /** @param {Step[]} list */
  const perform = (list) => {
    for (const [command, commandArgs, took] of list) {
      const code = deps.run(command, commandArgs);
      if (code !== 0) {
        explain(deps, code ?? 1);
        return code ?? 1;
      }
      if (took) deps.out(`time  preview/${took} ${deps.now() - started} s`);
    }
    return 0;
  };
  const cluster = perform(clusterSteps(env));
  if (cluster !== 0) return cluster;
  return perform(chartSteps(env, deps.copy(env.PREVIEW_CHART || 'charts/my-home')));
}

/**
 * @param {string} root
 * @returns {Deps}
 */
export function realDeps(root) {
  return {
    run: (command, args) => spawnSync(command, [...args], { cwd: root, stdio: 'inherit' }).status,
    capture: (command, args) => {
      const ran = spawnSync(command, [...args], { cwd: root, encoding: 'utf8' });
      return `${ran.stdout ?? ''}${ran.stderr ?? ''}`.trimEnd();
    },
    copy: (from) => {
      const work = mkdtempSync(path.join(tmpdir(), 'preview-'));
      cpSync(path.join(root, from), path.join(work, 'chart'), { recursive: true });
      return work;
    },
    now: () => Math.floor(Date.now() / 1000),
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(
    process.argv.slice(2),
    process.env,
    realDeps(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')),
  );
