import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  budgetIn,
  budgetOf,
  cpuOf,
  main,
  memoryOf,
  overBudget,
  upgradeRequests,
} from './chart-upgrade-requests.mjs';

const deployment = (name, requests, extra = '', replicas = 1) => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: ${name}
  labels:
    app.kubernetes.io/name: my-home
spec:
  replicas: ${replicas}
${extra}  template:
    spec:
      containers:
        - name: ${name}
          resources:
            limits:
              cpu: "2"
              memory: 1536Mi
            requests:
              cpu: ${requests[0]}
              memory: ${requests[1]}
`;

const hookJob = `apiVersion: batch/v1
kind: Job
metadata:
  name: my-home-release
  annotations:
    helm.sh/hook: pre-install,pre-upgrade
spec:
  template:
    spec:
      containers:
        - name: release
          resources:
            requests: { cpu: 25m, memory: 96Mi }
            limits: { cpu: 500m, memory: 256Mi }
`;

const service = `apiVersion: v1
kind: Service
metadata:
  name: my-home-render
`;

const noSurge = `  strategy:
    type: RollingUpdate
    rollingUpdate: {maxSurge: 0, maxUnavailable: 1}
`;

const chart = (renderStrategy = '') =>
  [
    deployment('my-home-api', ['25m', '96Mi']),
    deployment('my-home-web', ['10m', '16Mi']),
    deployment('my-home-render', ['50m', '256Mi'], renderStrategy),
    hookJob,
    service,
  ].join('---\n');

describe('what an upgrade asks of the namespace', () => {
  it('is twice the pods when every Deployment rolls with the default surge', () => {
    const { steady, hook, rolling, peak } = upgradeRequests(chart());
    assert.deepEqual(steady, { cpu: 85, memory: 368 });
    assert.deepEqual(hook, { cpu: 110, memory: 464 });
    assert.deepEqual(rolling, { cpu: 170, memory: 736 });
    assert.deepEqual(peak, { cpu: 170, memory: 736 });
  });

  it('is less when the largest Deployment replaces its pod instead of adding one', () => {
    const { rolling, peak } = upgradeRequests(chart(noSurge));
    assert.deepEqual(rolling, { cpu: 120, memory: 480 });
    assert.deepEqual(peak, { cpu: 120, memory: 480 });
    const recreated = upgradeRequests(chart('  strategy:\n    type: Recreate\n'));
    assert.deepEqual(recreated.rolling, { cpu: 120, memory: 480 });
  });

  it('is the hook Job beside the running pods when that is more than the roll', () => {
    const only = [deployment('my-home-web', ['10m', '16Mi'], noSurge), hookJob].join('---\n');
    const { rolling, hook, peak } = upgradeRequests(only);
    assert.deepEqual(rolling, { cpu: 10, memory: 16 });
    assert.deepEqual(hook, { cpu: 35, memory: 112 });
    assert.deepEqual(peak, { cpu: 35, memory: 112 });
  });

  it('counts replicas, a surge in pods and a surge in percent', () => {
    const three = upgradeRequests(deployment('api', ['100m', '1Gi'], '', 3));
    assert.deepEqual(three.steady, { cpu: 300, memory: 3072 });
    assert.deepEqual(three.rolling, { cpu: 400, memory: 4096 });
    const two = '  strategy:\n    rollingUpdate:\n      maxSurge: 2\n';
    assert.deepEqual(upgradeRequests(deployment('api', ['0.5', '64Mi'], two)).rolling, {
      cpu: 1500,
      memory: 192,
    });
    const half = '  strategy:\n    rollingUpdate:\n      maxSurge: 50%\n';
    assert.deepEqual(upgradeRequests(deployment('api', ['10m', '10Mi'], half, 3)).rolling, {
      cpu: 50,
      memory: 50,
    });
  });

  it('ignores a Job that is no upgrade hook, and other kinds', () => {
    const plain = hookJob.replace('pre-install,pre-upgrade', 'post-delete');
    assert.deepEqual(upgradeRequests([plain, service].join('---\n')).peak, { cpu: 0, memory: 0 });
  });

  it('refuses what it cannot read instead of counting nothing', () => {
    const bare = deployment('api', ['25m', '96Mi']).replace(/ {12}requests:\n.*\n.*\n/, '');
    assert.throws(() => upgradeRequests(bare), /Deployment api states no requests/);
    assert.throws(() => upgradeRequests(deployment('api', ['25m', '96M'])), /no memory quantity/);
    assert.throws(() => upgradeRequests(deployment('api', ['lots', '96Mi'])), /no CPU quantity/);
    const odd = '  strategy:\n    rollingUpdate:\n      maxSurge: many\n';
    assert.throws(() => upgradeRequests(deployment('api', ['25m', '96Mi'], odd)), /maxSurge/);
  });
});

describe('quantities and budgets', () => {
  it('reads millicores, cores, Mi and Gi', () => {
    assert.equal(cpuOf('25m'), 25);
    assert.equal(cpuOf('"2"'), 2000);
    assert.equal(cpuOf('0.5'), 500);
    assert.equal(memoryOf('96Mi'), 96);
    assert.equal(memoryOf('1Gi'), 1024);
  });

  it('reads a budget from the command line and from the file of an environment', () => {
    assert.deepEqual(budgetOf('cpu=150m,memory=512Mi'), { cpu: 150, memory: 512 });
    assert.throws(() => budgetOf('memory=512Mi'), /a budget is/);
    const file = '{"staging": {"cpu": "150m", "memory": "512Mi"}}';
    assert.deepEqual(budgetIn(file, 'staging'), { cpu: 150, memory: 512 });
    assert.throws(() => budgetIn(file, 'production'), /no budget is stated for production/);
  });

  it('says nothing under the budget, and names every part above it', () => {
    const budget = { cpu: 150, memory: 512 };
    assert.deepEqual(overBudget(upgradeRequests(chart(noSurge)), budget), []);
    const told = overBudget(upgradeRequests(chart()), budget);
    assert.match(
      told[0],
      /170m CPU, more than the budget of 150m and 736Mi memory, more than the budget of 512Mi/,
    );
    assert.match(told[0], /maxSurge 0/);
    assert.ok(told.includes('  Deployment my-home-render: 1 × 50m / 256Mi, 1 more while it rolls'));
    assert.ok(told.includes('  Job my-home-release: 25m / 96Mi before the upgrade'));
    const memoryOnly = overBudget(upgradeRequests(chart()), { cpu: 200, memory: 512 });
    assert.match(memoryOnly[0], /requests 736Mi memory, more than the budget of 512Mi:/);
  });
});

describe('the command', () => {
  const io = () => {
    const said = { out: [], err: [] };
    return { said, log: (text) => said.out.push(text), error: (text) => said.err.push(text) };
  };

  it('prints the sums, and exits 1 above the budget', () => {
    const under = io();
    assert.equal(main(['--budget', 'cpu=150m,memory=512Mi'], chart(noSurge), under), 0);
    assert.deepEqual(JSON.parse(under.said.out[0]).peak, { cpu: 120, memory: 480 });
    const over = io();
    assert.equal(main(['--budget', 'cpu=150m,memory=512Mi'], chart(), over), 1);
    assert.match(over.said.err[0], /more than the budget/);
    const plain = io();
    assert.equal(main([], chart(), plain), 0);
  });

  it('exits 2 on a usage error and on a manifest it cannot read', () => {
    assert.equal(main(['--budget'], chart(), io()), 2);
    assert.equal(main(['--nonsense', 'x'], chart(), io()), 2);
    const unread = io();
    assert.equal(main([], deployment('api', ['lots', '96Mi']), unread), 2);
    assert.match(unread.said.err[0], /no CPU quantity/);
    assert.equal(main(['--help'], '', io()), 0);
  });

  it('runs on the chart of this repository as the chart check runs it', () => {
    const script = fileURLToPath(new URL('./chart-upgrade-requests.mjs', import.meta.url));
    const budget = fileURLToPath(
      new URL('../charts/my-home/ci/upgrade-budget.json', import.meta.url),
    );
    for (const environment of ['staging', 'production']) {
      const run = spawnSync('node', [script, '--budget-of', budget, environment], {
        input: chart(noSurge),
        encoding: 'utf8',
      });
      assert.equal(run.status, 0, run.stderr);
    }
  });
});
