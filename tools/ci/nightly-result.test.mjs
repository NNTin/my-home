import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { jobBlocks } from './check-staging-lock.mjs';

const WORKFLOWS = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../.github/workflows',
);
const read = (name) => readFileSync(path.join(WORKFLOWS, name), 'utf8');
const nightly = read('nightly.yml');
const staging = read('nightly-staging.yml');
const has = (job, line) => job.lines.some((given) => given.trim() === line);

describe('the job night of nightly.yml', () => {
  const jobs = jobBlocks(nightly);
  const night = jobs.at(-1);

  it('is the last job, waits for every other one, and always runs', () => {
    assert.equal(night?.name, 'night');
    const others = jobs.slice(0, -1).map(({ name }) => name);
    assert.ok(has(night, `needs: [${others.join(', ')}]`), `needs: [${others.join(', ')}]`);
    assert.ok(has(night, 'if: always()'));
  });

  it('reads every lane and the night before, and keeps its result as the artifact night', () => {
    for (const line of [
      'pattern: night-lane-*',
      'if gh run download "$run" --name night --dir previous; then',
      `run: '"$SCRIPTS/night.sh" summary --lanes lanes --record night.json --previous previous/night.json'`,
      'name: night',
      'path: night.json',
    ])
      assert.ok(has(night, line), line);
  });
});

describe('the lanes of the nightly', () => {
  it('has no schedule: the NUC starts the night', () => {
    assert.doesNotMatch(nightly, /^\s*(?:-\s*)?(?:schedule|cron):/m);
  });

  it('runs the lanes on staging on main only: a branch runs the code lanes', () => {
    const lane = jobBlocks(nightly).find(({ name }) => name === 'staging');
    assert.ok(lane && has(lane, "if: github.ref == 'refs/heads/main'"));
  });

  it('every job on staging keeps its lane for the summary, and runs only when staging is counted', () => {
    for (const job of jobBlocks(staging)) {
      assert.ok(has(job, 'path: night-lane.json'), `${job.name} keeps no lane`);
      if (job.name !== 'staging')
        assert.ok(
          job.lines.some(
            (line) =>
              /^ {4}if: /.test(line) && line.includes("needs.staging.outputs.counted == 'true'"),
          ),
          `${job.name} runs though staging is not counted`,
        );
    }
  });

  it('a check on staging never fails its job by itself: the step after it gives the lane its result', () => {
    const lines = staging.split('\n').map((line) => line.trim());
    const checks = lines.flatMap((line, at) =>
      line === 'uses: ./.github/actions/staging-check' ? [at] : [],
    );
    assert.equal(checks.length, 2);
    for (const at of checks) {
      assert.equal(lines[at - 1], 'continue-on-error: true');
      const next = lines.slice(at).findIndex((line) => line.startsWith('- name: '));
      assert.equal(lines[at + next], "- name: The night's result of this lane");
    }
  });
});
