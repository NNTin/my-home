// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main, REQUIRED } from './preview-up.mjs';

const ENV = {
  REVISION: 'a'.repeat(40),
  PREVIEW_RELEASE: '0.1.0-preview.9.1',
  PREVIEW_HOST: 'home-pr-9-1.example.org',
  API_DIGEST: 'sha256:1',
  WEB_DIGEST: 'sha256:2',
  RENDER_DIGEST: 'sha256:3',
  MASKS_DIGEST: 'sha256:4',
  REGISTRY_USER: 'bot',
  REGISTRY_TOKEN: 'secret',
};

/**
 * @param {Record<string, string>} env
 * @param {(command: string, args: readonly string[]) => number} [status]
 */
function up(env, status = () => 0) {
  /** @type {string[]} */
  const ran = [];
  /** @type {string[]} */
  const captured = [];
  /** @type {string[]} */
  const out = [];
  /** @type {string[]} */
  const err = [];
  let clock = 0;
  const code = main([], env, {
    run: (command, args) => {
      ran.push(`${command} ${args.join(' ')}`);
      clock += 10;
      return status(command, args);
    },
    capture: (command, args) => {
      captured.push(`${command} ${args.join(' ')}`);
      return `${command} said`;
    },
    copy: (from) => {
      ran.push(`copy ${from}`);
      return '/work';
    },
    now: () => clock,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  });
  return { code, ran, captured, out: out.join('\n'), err: err.join('\n') };
}

describe('preview-up', () => {
  it('builds the cluster, then installs the chart stamped with this run, and says how long each took', () => {
    const result = up(ENV);
    assert.equal(result.code, 0, result.out);
    assert.match(
      result.ran[0] ?? '',
      /^kind create cluster --name preview --image mirror\.gcr\.io\/kindest\/node:v1\.36\.4@sha256:/,
    );
    const copied = result.ran.indexOf('copy charts/my-home');
    assert.ok(
      copied > result.ran.findIndex((line) => line.includes('rollout status deployment/postgres')),
    );
    assert.deepEqual(result.ran.slice(copied + 1, copied + 5), [
      'python3 tools/stamp-chart-digests.py sha256:1 sha256:2 sha256:3 sha256:4 /work/chart/values.yaml',
      'python3 tools/stamp-chart-environment.py staging /work/chart/values.yaml',
      `helm package /work/chart --version 0.1.0-preview.9.1 --app-version ${ENV.REVISION} --destination /work`,
      'helm install my-home /work/my-home-0.1.0-preview.9.1.tgz --namespace my-home --set imagePullSecrets[0].name=ghcr-read --set api.publicOrigin.staging=https://home-pr-9-1.example.org --set api.resources.limits.cpu=2 --set web.resources.limits.cpu=1 --wait --timeout 8m',
    ]);
    assert.match(
      result.out,
      /time {2}preview\/cluster 20 s\ntime {2}preview\/postgres 60 s\ntime {2}preview\/chart 100 s/,
    );
    assert.deepEqual(result.captured, []);
  });

  it('brings up a second cluster of its own name, port and chart when asked', () => {
    const result = up({
      ...ENV,
      PREVIEW_CLUSTER: 'preview-base',
      PREVIEW_KIND_CONFIG: 'tools/ci/preview/kind-base.yaml',
      PREVIEW_CHART: 'sides/base/charts/my-home',
    });
    assert.equal(result.code, 0, result.out);
    assert.match(
      result.ran[0] ?? '',
      /^kind create cluster --name preview-base --image \S+ --config tools\/ci\/preview\/kind-base\.yaml /,
    );
    assert.ok(result.ran.includes('copy sides/base/charts/my-home'));
  });

  it('puts the second cluster’s web service on 30081 and the first’s on 30080', () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
    const config = (/** @type {string} */ name) =>
      readFileSync(path.join(root, 'tools/ci/preview', name), 'utf8');
    assert.match(config('kind.yaml'), /containerPort: 30080\n\s+hostPort: 30080\n/);
    assert.equal(
      config('kind-base.yaml'),
      config('kind.yaml').replace('hostPort: 30080', 'hostPort: 30081'),
    );
  });

  it('refuses to start without any of its settings', () => {
    for (const name of REQUIRED) {
      const result = up({ ...ENV, [name]: '' });
      assert.equal(result.code, 2);
      assert.equal(result.err, `preview-up.sh: ${name} is not set`);
      assert.deepEqual(result.ran, []);
    }
  });

  it('stops at the first step that fails and shows the cluster as it was', () => {
    const result = up(ENV, (command, args) =>
      command === 'kubectl' && args.includes('rollout') ? 7 : 0,
    );
    assert.equal(result.code, 7);
    assert.ok(!result.ran.includes('copy charts/my-home'));
    assert.match(result.out, /::group::The cluster when it failed/);
    assert.match(result.out, /::error::the preview's cluster did not come up \(exit 7\)/);
    assert.equal(result.captured.length, 3);
    assert.match(
      result.captured[2] ?? '',
      /logs --all-containers --prefix --tail=60 -l app\.kubernetes\.io\/name=my-home/,
    );
  });

  it('is started by its launcher, which keeps the path the workflow names', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const ran = spawnSync('bash', [path.join(here, 'preview-up.sh'), '--help'], {
      encoding: 'utf8',
    });
    assert.equal(ran.status, 0);
    assert.match(ran.stdout, /^preview-up\.sh\n/);
  });
});
