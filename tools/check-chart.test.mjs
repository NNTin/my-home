// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { main } from './check-chart.mjs';

/**
 * @param {(args: readonly string[]) => { status: number, stdout?: string }} helm
 * @param {{ kubeconform?: boolean, budget?: string, stamp?: number }} [options]
 */
function fake(helm, options = {}) {
  /** @type {string[]} */
  const out = [];
  /** @type {string[]} */
  const err = [];
  /** @type {string[][]} */
  const calls = [];
  let removed = 0;
  /** @type {import('./check-chart.mjs').Deps} */
  const deps = {
    run: (command, args) => {
      calls.push([command, ...args]);
      if (command === 'helm') return { stdout: '', ...helm(args) };
      if (command === 'node') return { status: options.stamp ?? 0, stdout: '' };
      return { status: 0, stdout: '' };
    },
    has: () => options.kubeconform ?? false,
    read: (file) => {
      if (file.endsWith('upgrade-budget.json'))
        return (
          options.budget ??
          '{"staging":{"cpu":"1000m","memory":"4096Mi"},"production":{"cpu":"1000m","memory":"4096Mi"}}'
        );
      if (file.endsWith('Chart.yaml')) return 'version: 1.0.0\n';
      throw new Error(file);
    },
    copy: () => ({ dir: '/tmp/copy', remove: () => removed++ }),
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  };
  return { deps, out, err, calls, removed: () => removed };
}

/** @param {readonly string[]} args @param {string[]} words */
const has = (args, ...words) => words.every((word) => args.includes(word));

test('a chart that does not lint fails before anything renders', () => {
  const run = fake((args) => ({ status: args[0] === 'lint' ? 1 : 0 }));
  assert.equal(main(run.deps), 1);
  assert.deepEqual(run.err, ['FAIL helm lint charts/my-home failed']);
  assert.equal(run.calls.length, 1);
});

test('a chart that renders without its digests fails', () => {
  const run = fake((args) => ({ status: 0, stdout: has(args, '-f') ? 'x' : '' }));
  assert.equal(main(run.deps), 1);
  assert.deepEqual(run.err, ['FAIL a chart without image digests rendered']);
});

test('the rendered chart is checked by kubeconform only when kubeconform is there', () => {
  const without = fake((args) => ({ status: args[0] === 'lint' || has(args, '-f') ? 0 : 1 }));
  main(without.deps);
  assert.ok(!without.calls.some(([command]) => command === 'kubeconform'));
  const withIt = fake((args) => ({ status: args[0] === 'lint' || has(args, '-f') ? 0 : 1 }), {
    kubeconform: true,
  });
  main(withIt.deps);
  assert.ok(withIt.calls.some(([command]) => command === 'kubeconform'));
});

test('an error that is not a contract failure is thrown, not reported as one', () => {
  const run = fake(() => {
    throw new TypeError('boom');
  });
  assert.throws(() => main(run.deps), TypeError);
});
