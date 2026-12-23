import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { jobBlocks } from '../ci/check-staging-lock.mjs';
import { main, result } from './result.mjs';

const TWO = JSON.stringify([
  { target: 'web-save', package: 'apps/web', postgres: false },
  { target: 'api-write', package: 'apps/api', postgres: true },
]);
const onPullRequest = (given) =>
  result({ event: 'pull_request', scope: 'full', plan: 'success', ...given });

describe('the one result of the mutation jobs', () => {
  it('passes when every planned target passed, naming them', () => {
    const verdict = onPullRequest({ targets: TWO, mutation: 'success' });
    assert.equal(verdict.passed, true);
    assert.equal(verdict.text, 'passed');
    assert.match(verdict.detail, /`web-save`, `api-write`/);
  });

  it('passes when nothing was planned, and says so instead of "passed"', () => {
    for (const targets of ['[]', '']) {
      const verdict = onPullRequest({ targets, mutation: 'skipped' });
      assert.equal(verdict.passed, true);
      assert.equal(verdict.text, 'nothing planned');
    }
  });

  it('fails when a target failed, was cancelled or did not finish', () => {
    for (const [mutation, why] of [
      ['failure', 'a target failed'],
      ['cancelled', 'a target was cancelled'],
      ['skipped', 'the targets did not run to their end'],
      ['', 'the targets did not run to their end'],
    ]) {
      const verdict = onPullRequest({ targets: TWO, mutation });
      assert.equal(verdict.passed, false, mutation);
      assert.equal(verdict.text, `FAILED, ${why}`);
    }
  });

  it('fails when the plan failed, was cancelled or printed no list of targets', () => {
    assert.equal(onPullRequest({ plan: 'failure' }).passed, false);
    assert.equal(onPullRequest({ plan: 'cancelled' }).text, 'FAILED, the plan was cancelled');
    assert.equal(onPullRequest({ plan: '' }).passed, false);
    for (const targets of ['{', '{"target":"web-save"}', '[{"package":"apps/web"}]', '[null]'])
      assert.equal(
        onPullRequest({ targets, mutation: 'success' }).text,
        'FAILED, the plan cannot be read',
      );
  });

  it('a plan that was skipped passes only where no plan is due', () => {
    for (const event of ['push', 'merge_group', 'workflow_dispatch'])
      assert.equal(result({ event, scope: 'full', plan: 'skipped' }).text, 'nothing planned');
    assert.equal(
      result({ event: 'pull_request', scope: 'light', plan: 'skipped' }).text,
      'nothing planned',
    );
    const cut = result({ event: 'pull_request', scope: 'full', plan: 'skipped' });
    assert.equal(cut.passed, false);
    assert.equal(cut.text, 'FAILED, the plan did not run');
  });
});

describe('result.mjs', () => {
  it('writes the verdict to the summary and exits 0 or 1 with it', () => {
    const summary = path.join(mkdtempSync(path.join(tmpdir(), 'mutation-result-')), 'summary');
    const env = { EVENT: 'pull_request', SCOPE: 'full', PLAN: 'success', TARGETS: TWO };
    const said = [];
    assert.equal(
      main([], { ...env, MUTATION: 'success', GITHUB_STEP_SUMMARY: summary }, (l) => said.push(l)),
      0,
    );
    assert.match(readFileSync(summary, 'utf8'), /^### Mutation: passed\n/);
    assert.equal(
      main([], { ...env, MUTATION: 'failure' }, (l) => said.push(l)),
      1,
    );
    assert.equal(said.at(-1), '::error::mutation: FAILED, a target failed');
    assert.equal(
      main(['--help'], {}, (l) => said.push(l)),
      0,
    );
    assert.equal(
      main(['x'], {}, (l) => said.push(l)),
      2,
    );
  });
});

describe('the job mutation-result of ci.yml', () => {
  const ci = readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.github/workflows/ci.yml'),
    'utf8',
  );
  const job = jobBlocks(ci).find(({ name }) => name === 'mutation-result');
  const has = (line) => job?.lines.some((given) => given.trim() === line);

  it('is named exactly that, waits for the plan and every target, and always runs', () => {
    assert.ok(job, 'ci.yml has no job mutation-result');
    assert.equal(
      job.lines.some((line) => /^ {4}name:/.test(line)),
      false,
      'a name: would rename the check',
    );
    assert.ok(has('needs: [changes, mutation-plan, mutation]'));
    assert.ok(has('if: always()'));
  });

  it('hands the script the results it judges', () => {
    for (const line of [
      'EVENT: ${{ github.event_name }}',
      'SCOPE: ${{ needs.changes.outputs.scope }}',
      'PLAN: ${{ needs.mutation-plan.result }}',
      'TARGETS: ${{ needs.mutation-plan.outputs.targets }}',
      'MUTATION: ${{ needs.mutation.result }}',
      'run: node tools/mutation/result.mjs',
    ])
      assert.ok(has(line), line);
  });
});
