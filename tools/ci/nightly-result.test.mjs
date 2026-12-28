import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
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

function stepsOf(job) {
  const steps = [];
  for (const line of job.lines) {
    const first = /^ {6}- (?:name|uses|run): (.*)$/.exec(line);
    if (first) steps.push({ name: first[1], lines: [line.slice(8)], run: [] });
    else if (steps.length && /^ {8}/.test(line)) {
      const step = steps.at(-1);
      if (/^ {10}/.test(line) && step.lines.at(-1) === 'run: |') step.run.push(line.slice(10));
      else if (!/^ {10}/.test(line)) step.lines.push(line.slice(8));
    }
  }
  return steps;
}
const everyStep = [nightly, staging].flatMap((text) =>
  jobBlocks(text).flatMap((job) => stepsOf(job).map((step) => ({ ...step, job: job.name }))),
);
const ONLY_REPORTS = /reported only|never failing/i;
const KEEPS_THE_LANE = /^Keep this lane's result/;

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

describe('the job properties of nightly.yml, a finder', () => {
  const jobs = jobBlocks(nightly);
  const properties = jobs.find(({ name }) => name === 'properties');

  it('runs every package after one failed, and leaves the result to night.sh properties', () => {
    assert.ok(properties);
    for (const line of [
      'pnpm -r --no-bail --no-sort --report-summary --workspace-concurrency=1 test',
      'echo "exit=$?" >> "$GITHUB_OUTPUT"',
      'PROPERTY_REPORTS: ${{ github.workspace }}/property-reports',
      '.claude/skills/my-home-environments/scripts/night.sh properties --exit "$SUITES_EXIT"',
      '--summary pnpm-exec-summary.json --reports "$PROPERTY_REPORTS" --homes data/homes --out night-lane.json',
      'name: night-lane-properties',
      'path: night-lane.json',
    ])
      assert.ok(has(properties, line), line);
  });

  it('runs the packages that depend on a failed one too: pnpm skips them in its sorted order', () => {
    const suites = stepsOf(properties).find(({ name }) => name.startsWith('The vitest suites'));
    const command = suites?.run.find((line) => line.startsWith('pnpm -r '));
    assert.ok(command, 'the suites step runs pnpm -r');
    const dir = mkdtempSync(path.join(tmpdir(), 'nightly-suites-'));
    writeFileSync(path.join(dir, 'pnpm-workspace.yaml'), 'packages:\n  - "p/*"\n');
    writeFileSync(path.join(dir, 'package.json'), '{"name":"root","private":true}');
    const pkg = (name, test, dependencies = {}) => {
      mkdirSync(path.join(dir, 'p', name), { recursive: true });
      writeFileSync(
        path.join(dir, 'p', name, 'package.json'),
        JSON.stringify({ name, private: true, dependencies, scripts: { test } }),
      );
    };
    pkg('shared', 'exit 1');
    pkg('web', 'exit 0', { shared: 'workspace:*' });
    const env = { ...process.env, CI: '', npm_config_offline: 'true' };
    const install = spawnSync('pnpm', ['install', '--offline'], {
      cwd: dir,
      env,
      encoding: 'utf8',
    });
    assert.equal(install.status, 0, install.stderr);
    const ran = spawnSync('bash', ['-c', command], { cwd: dir, env, encoding: 'utf8' });
    assert.notEqual(ran.status, 0);
    const status = JSON.parse(
      readFileSync(path.join(dir, 'pnpm-exec-summary.json'), 'utf8'),
    ).executionStatus;
    const of = (name) => status[path.join(dir, 'p', name)]?.status;
    assert.equal(of('shared'), 'failure');
    assert.equal(of('web'), 'passed');
  });

  it('alone may write issues: no other job of the night, and not the workflow', () => {
    assert.ok(properties && has(properties, 'issues: write'));
    for (const text of [nightly, staging]) {
      const writers = jobBlocks(text).filter((job) => has(job, 'issues: write'));
      assert.deepEqual(
        writers.map(({ name }) => name),
        text === nightly ? ['properties'] : [],
      );
      assert.equal(text.match(/issues: write/g)?.length ?? 0, text === nightly ? 1 : 0);
    }
  });

  it('gets a report from every package whose tests vitest runs', () => {
    const root = path.resolve(WORKFLOWS, '../..');
    const packages = ['apps', 'packages']
      .flatMap((dir) => readdirSync(path.join(root, dir)).map((name) => path.join(dir, name)))
      .concat('.claude/skills')
      .filter((dir) => existsSync(path.join(root, dir, 'package.json')));
    const withVitest = packages.filter((dir) =>
      /\bvitest\b/.test(
        JSON.parse(readFileSync(path.join(root, dir, 'package.json'), 'utf8')).scripts?.test ?? '',
      ),
    );
    assert.ok(withVitest.length >= 5, `${withVitest.length} packages run vitest`);
    for (const dir of withVitest) {
      const config = ['vitest.config.ts', 'vite.config.ts']
        .map((name) => path.join(root, dir, name))
        .find((file) => existsSync(file));
      assert.ok(config, `${dir} has no vitest config`);
      assert.match(
        readFileSync(config, 'utf8'),
        /\.\.\.propertyReport\(\)/,
        `${dir}: its vitest config spreads propertyReport() into test, or a failure there has no report`,
      );
    }
  });
});

describe('the lanes of the nightly', () => {
  it('runs every night at 01:30 UTC on the default branch, develop, and on a dispatch', () => {
    const on = nightly.slice(nightly.indexOf('\non:\n'), nightly.indexOf('\npermissions:'));
    assert.match(on, /^ {2}schedule:\n {4}- cron: '30 1 \* \* \*'$/m);
    assert.match(on, /^ {2}workflow_dispatch:$/m);
    assert.equal(nightly.match(/- cron:/g)?.length, 1);
  });

  it('runs the lanes on staging on develop only: a branch runs the code lanes', () => {
    const lane = jobBlocks(nightly).find(({ name }) => name === 'staging');
    assert.ok(lane && has(lane, "if: github.ref == 'refs/heads/develop'"));
  });

  it('names main only where staging is compared with what promote deployed, and finds the nights on its own branch', () => {
    for (const text of [nightly, staging]) {
      assert.doesNotMatch(text, /refs\/heads\/main|--branch main\b/);
      for (const list of text.match(/gh run list --workflow nightly\.yml[^\n]*/g) ?? [])
        assert.match(list, /--branch "\$GITHUB_REF_NAME"/, list);
    }
    assert.match(
      staging,
      /- name: What staging runs tonight, against main's head, since promote deploys main/,
    );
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

  it('visual-diff on staging judges the views by the baseline at the commit staging runs, named in the job', () => {
    const steps = stepsOf(jobBlocks(staging).find(({ name }) => name === 'checks'));
    const at = steps.findIndex(({ name }) =>
      name.startsWith('The visual baseline at the commit staging runs'),
    );
    assert.ok(
      at >= 0 &&
        at <
          steps.findIndex(({ lines }) => lines.includes('uses: ./.github/actions/staging-check')),
    );
    assert.ok(steps[at].lines.includes("if: matrix.check == 'visual-diff'"));
    const dir = mkdtempSync(path.join(tmpdir(), 'nightly-baseline-'));
    const bin = path.join(dir, 'bin');
    mkdirSync(bin);
    const fake = (name, body) =>
      writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
    fake('node', 'echo "$*" > "$CALLS/node"');
    fake('git', '[ "$1" = show ] || exit 1; echo "$2" > "$CALLS/git"; echo \'{"at":"main"}\'');
    const revision = 'f'.repeat(40);
    const env = {
      PATH: `${bin}:${process.env.PATH}`,
      CALLS: dir,
      REVISION: revision,
      RUNNER_TEMP: dir,
      GITHUB_ENV: path.join(dir, 'env'),
    };
    const ran = spawnSync('bash', ['-e', '-c', steps[at].run.join('\n')], {
      cwd: dir,
      env,
      encoding: 'utf8',
    });
    assert.equal(ran.status, 0, ran.stderr);
    assert.equal(
      readFileSync(path.join(dir, 'node'), 'utf8').trim(),
      `tools/ci/fetch.mjs ${revision}`,
    );
    assert.equal(
      readFileSync(path.join(dir, 'git'), 'utf8').trim(),
      `${revision}:.claude/skills/my-home-environments/scripts/visual-baseline.json`,
    );
    assert.equal(
      readFileSync(path.join(dir, 'visual-baseline.json'), 'utf8').trim(),
      '{"at":"main"}',
    );
    assert.equal(
      readFileSync(path.join(dir, 'env'), 'utf8'),
      `VISUAL_BASELINE_FILE=${dir}/visual-baseline.json\nVISUAL_BASELINE_AT=${revision}\n`,
    );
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

describe('a step of the nightly that only reports', () => {
  const reporting = everyStep.filter(
    (step) => ONLY_REPORTS.test(step.name) || step.run.some((line) => ONLY_REPORTS.test(line)),
  );
  const against = reporting.find(
    ({ name }) => name === 'Against the last green night, reported only',
  );

  it('cannot fail its job: its failure is tolerated, no command of it ends the script, and it ends with exit 0', () => {
    assert.ok(against, 'the comparison with the last green night is such a step');
    for (const step of reporting) {
      const at = `${step.job}: ${step.name}`;
      assert.ok(step.lines.includes('continue-on-error: true'), `${at} has no continue-on-error`);
      assert.match(step.run[0] ?? '', /^set \+e\b/, `${at} does not start with set +e`);
      assert.equal(step.run.at(-1), 'exit 0', `${at} does not end with exit 0`);
    }
  });

  it('after a lane is kept, a step only keeps files or only reports: none judges where the lane cannot say it', () => {
    for (const job of jobBlocks(staging)) {
      const steps = stepsOf(job);
      const kept = steps.findIndex(({ name }) => KEEPS_THE_LANE.test(name));
      assert.ok(kept >= 0, `${job.name} keeps no lane`);
      for (const step of steps.slice(kept + 1))
        assert.ok(
          step.lines.some((line) => line.startsWith('uses: actions/upload-artifact@')) ||
            step.lines.includes('continue-on-error: true'),
          `${job.name}: "${step.name}" can fail the job after its lane was kept`,
        );
    }
  });

  it("the live check's timed budgets write their failure into the lane, before it is kept", () => {
    const steps = stepsOf(jobBlocks(staging).find(({ name }) => name === 'checks'));
    const timed = steps.findIndex(({ name }) => name.startsWith("The live check's timed budgets"));
    assert.ok(timed >= 0 && timed < steps.findIndex(({ name }) => KEEPS_THE_LANE.test(name)));
    assert.ok(
      steps[timed].run.includes(
        'if [ "$RESULT" = pass ]; then lane=(--lane "$LANE" --out night-lane.json); fi',
      ),
    );
  });

  function night({
    list = 'echo 48872040856',
    download = 'mkdir -p last-night/nightly-shots-3',
    compare,
  }) {
    const dir = mkdtempSync(path.join(tmpdir(), 'nightly-reported-'));
    const script = (name, body) => {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(path.join(dir, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
    };
    script(
      'bin/gh',
      `if [ "$2" = list ]; then [[ " $* " == *' --branch develop '* ]] || exit 9; ${list}; elif [ "$2" = download ]; then ${download}; else exit 1; fi`,
    );
    script('scripts/visual-diff.sh', compare);
    script('step.sh', against.run.join('\n'));
    const ran = spawnSync('bash', ['-e', path.join(dir, 'step.sh')], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        PATH: `${path.join(dir, 'bin')}:${process.env.PATH}`,
        GITHUB_STEP_SUMMARY: path.join(dir, 'summary'),
        SCRIPTS: path.join(dir, 'scripts'),
        SHARD: '2/4',
        GITHUB_REF_NAME: 'develop',
      },
    });
    return { code: ran.status, summary: readFileSync(path.join(dir, 'summary'), 'utf8') };
  }

  it('ends 0 under bash -e when the comparison fails, as against a night whose manifest names no browser, and says its exit code', () => {
    const failed = night({
      compare: 'echo "visual-diff.sh: manifest.json answered an unexpected shape" >&2; exit 1',
    });
    assert.equal(failed.code, 0);
    assert.match(failed.summary, /### visual-diff 2\/4 against the last green night/);
    assert.match(failed.summary, /manifest\.json answered an unexpected shape/);
    assert.match(
      failed.summary,
      /The comparison with last-night\/nightly-shots-3\/ ended with exit code 1: reported here, and it fails nothing\./,
    );
    const fine = night({ compare: 'echo "all 7 views identical"' });
    assert.equal(fine.code, 0);
    assert.match(fine.summary, /all 7 views identical/);
    assert.doesNotMatch(fine.summary, /exit code/);
  });

  it('ends 0 when the green nights cannot be listed, there is none, or the last one left no shots', () => {
    const compare = 'exit 1';
    for (const [given, said] of [
      [{ list: 'exit 1' }, /The green nights could not be listed/],
      [{ list: 'echo' }, /No green night before this one\./],
      [{ download: 'exit 1' }, /The last green night \(run 48872040856\) left no shots\./],
    ]) {
      const ran = night({ ...given, compare });
      assert.equal(ran.code, 0);
      assert.match(ran.summary, said);
    }
  });
});
