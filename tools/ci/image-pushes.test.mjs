import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const ACTION = '.github/actions/push-image/action.yml';
const BUILD_PUSH = /uses: docker\/build-push-action@/;

const steps = (text) =>
  text
    .split(/\n(?=\s*- (?:name|uses|id):)/)
    .filter((step) => BUILD_PUSH.test(step) || step.includes('./.github/actions/push-image'));
const withOf = (step) => step.slice(step.indexOf('with:')).replace(/^\s+/gm, '').trim();

describe('the images CI pushes to GHCR', () => {
  const workflows = readdirSync(path.join(root, '.github/workflows')).map((file) => [
    file,
    read(path.join('.github/workflows', file)),
  ]);

  it('are pushed through the push-image action, never by build-push-action itself', () => {
    const direct = workflows.flatMap(([file, text]) =>
      steps(text)
        .filter((step) => BUILD_PUSH.test(step) && /^\s*push: true\s*$/m.test(step))
        .map((step) => `${file}: ${step.match(/name: (.*)/)?.[1] ?? step.slice(0, 60)}`),
    );
    assert.deepEqual(direct, []);
  });

  it('are the publish steps of develop, main, the benchmark and the Android distribution', () => {
    const through = Object.fromEntries(
      workflows.map(([file, text]) => [
        file,
        steps(text).filter((step) => step.includes('./.github/actions/push-image')).length,
      ]),
    );
    assert.equal(through['develop.yml'], 4);
    assert.equal(through['main.yml'], 4);
    assert.equal(through['benchmark.yml'], 4);
    assert.equal(through['android.yml'], 1);
  });

  it('are pushed once more, with the same inputs, only when the first push failed', () => {
    const action = read(ACTION);
    const [first, again] = steps(action).filter((step) => BUILD_PUSH.test(step));
    assert.ok(first && again && steps(action).filter((s) => BUILD_PUSH.test(s)).length === 2);
    assert.match(first, /id: first\n\s*continue-on-error: true/);
    assert.match(again, /id: again\n\s*if: steps\.first\.outcome == 'failure'/);
    assert.equal(withOf(again), withOf(first));
    assert.match(withOf(first), /^push: true$/m);
  });

  it('say that the first push failed, and give the digest of the push that succeeded', () => {
    const action = read(ACTION);
    assert.match(action, /if: steps\.first\.outcome == 'failure'\n\s*shell: bash/);
    assert.match(action, /::warning title=Push refused::/);
    assert.match(action, /GITHUB_STEP_SUMMARY/);
    assert.match(
      action,
      /value: \$\{\{ steps\.first\.outputs\.digest \|\| steps\.again\.outputs\.digest \}\}/,
    );
  });
});
