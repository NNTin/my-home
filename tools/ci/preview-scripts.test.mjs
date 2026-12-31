import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

function stubbed(tool, script) {
  const bin = mkdtempSync(path.join(tmpdir(), 'preview-stub-'));
  writeFileSync(path.join(bin, tool), `#!/usr/bin/env bash\n${script}\n`);
  chmodSync(path.join(bin, tool), 0o755);
  return bin;
}

describe('the preview workflow', () => {
  const workflows = new URL('../../.github/workflows/', import.meta.url);
  const develop = readFileSync(new URL('develop.yml', workflows), 'utf8');
  const main = readFileSync(new URL('main.yml', workflows), 'utf8');
  const pr = readFileSync(new URL('pr.yml', workflows), 'utf8');
  const jobOf = (workflow, id) => workflow.split(`\n  ${id}:\n`)[1]?.split(/\n {2}\S/)[0] ?? '';
  const environment = readFileSync(new URL('environment-checks.yml', workflows), 'utf8');
  const environmentJob = (id) => environment.split(`\n  ${id}:\n`)[1]?.split(/\n {2}\S/)[0] ?? '';

  it('queues the reusable workflow after publishing images and keeps the preview jobs inside it', () => {
    const caller = jobOf(develop, 'environment-checks');
    assert.match(caller, /^ {4}needs: publish$/m);
    assert.match(caller, /^ {6}target: preview$/m);
    assert.match(caller, /^ {4}uses: \.\/\.github\/workflows\/environment-checks\.yml$/m);
    assert.match(caller, /\n {4}concurrency:\n {6}group: .*'my-home-preview'.*\n {6}queue: max\n/);
    for (const id of ['preview', 'preview-ready', 'staging-checks', 'staging-checks-result']) {
      const definition = new RegExp(`^ {2}${id}:$`, 'm');
      assert.match(environment, definition);
      for (const workflow of [develop, main, pr]) assert.doesNotMatch(workflow, definition);
    }
  });

  it('lists every check once, each shard complete, slowest first, so a queue for runners starts the long ones first', () => {
    const job = environmentJob('staging-checks');
    assert.match(job, /^ {6}matrix:\n {8}include:\n/m);
    assert.doesNotMatch(job, /^ {8}check:/m);
    const rows = [
      ...job.matchAll(
        /^ {10}- \{ check: ([a-z-]+), (?:shard: (\d+)\/(\d+), )?seconds: (\d+) \}$/gm,
      ),
    ];
    assert.equal(rows.length, (job.match(/^ {10}- /gm) ?? []).length);
    const seconds = rows.map((row) => Number(row[4]));
    assert.deepEqual(
      seconds,
      [...seconds].sort((a, b) => b - a),
    );
    const shards = new Map();
    for (const [, check, part, of] of rows) {
      const parts = shards.get(check) ?? [];
      parts.push(part === undefined ? '1/1' : `${part}/${of}`);
      shards.set(check, parts);
    }
    for (const [check, parts] of shards) {
      const n = Number(parts[0].split('/')[1]);
      const want = Array.from({ length: n }, (_, i) => `${i + 1}/${n}`);
      assert.deepEqual([...parts].sort(), want, check);
    }
    assert.deepEqual([...shards.keys()].sort(), [
      'camera',
      'catalog',
      'compass',
      'light',
      'live',
      'mcp',
      'mcp-app',
      'mobile',
      'visual-diff',
      'walk',
    ]);
    for (const workflow of [develop, main, environment])
      assert.doesNotMatch(workflow, /mcp-app-smoke:/);
  });

  it("ends the preview job's log with the failed checks' FAIL lines when its hold failed", () => {
    const steps = environmentJob('preview').split('\n      - ');
    const last = steps.at(-1) ?? '';
    assert.match(last, /^name: The checks that did not pass, and what they said$/m);
    assert.match(last, /^ {8}if: always\(\) && steps\.hold\.outcome == 'failure'$/m);
    assert.match(last, /scripts\/failed-checks\.sh$/m);
    assert.match(
      environmentJob('preview'),
      /^ {8}id: hold\n {8}if: .*\n {8}env:[\s\S]*?preview-hold\.sh$/m,
    );
  });

  it('tells the last step that the hold timed out, and which checks were open', () => {
    const last = environmentJob('preview').split('\n      - ').at(-1) ?? '';
    assert.match(last, /^ {10}HOLD_TIMED_OUT: \$\{\{ steps\.hold\.outputs\.timed-out \}\}$/m);
    assert.match(last, /^ {10}HOLD_SECONDS: \$\{\{ steps\.hold\.outputs\.seconds \}\}$/m);
    assert.match(last, /^ {10}HOLD_OPEN: \$\{\{ steps\.hold\.outputs\.open \}\}$/m);
  });

  it("runs perf's two shards at once on a preview only: on staging, and in the night, one after the other", () => {
    const perf = environmentJob('perf');
    assert.match(perf, /^ {6}max-parallel: \$\{\{ inputs\.target == 'preview' && 2 \|\| 1 \}\}$/m);
    assert.match(perf, /^ {8}shard: \[1\/2, 2\/2\]$/m);
    const nightly = readFileSync(new URL('nightly-staging.yml', workflows), 'utf8');
    const night = nightly.split('\n  perf:\n')[1]?.split(/\n {2}\S/)[0] ?? '';
    assert.match(night, /^ {6}max-parallel: 1$/m);
    assert.match(night, /^ {8}shard: \[1\/2, 2\/2\]$/m);
  });

  it("queues the checks for their runners while perf runs, and starts them only after perf's shards", () => {
    const checks = environmentJob('staging-checks');
    assert.match(checks, /^ {4}needs: \[preview-ready, perf-gate\]$/m);
    assert.doesNotMatch(checks, /needs\.perf-gate\.result/, 'a gate that gave up skips no check');
    const steps = checks.split('\n      - ');
    const wait = steps.findIndex((step) => step.includes('node tools/ci/perf-wait.mjs'));
    const run = steps.findIndex((step) => step.includes('uses: ./.github/actions/staging-check'));
    assert.ok(wait > 0 && wait < run, 'the wait comes before the check');
    assert.match(steps[wait] ?? '', /^ {8}if: steps\.token\.outputs\.present == 'true'$/m);
    const gate = environmentJob('perf-gate');
    assert.match(gate, /^ {4}needs: preview-ready$/m);
    assert.match(gate, /inputs\.target == 'staging'/);
    assert.match(gate, /node tools\/ci\/perf-wait\.mjs$/m);
    assert.match(gate, /^ {10}PERF_WAIT_SECONDS: 1680$/m);
    assert.match(gate, /^ {4}timeout-minutes: 30$/m);
    assert.doesNotMatch(gate, /^ {4}name: staging-checks/m, 'the hold counts only the checks');
  });

  it('profiles a drag on staging after a merge, in the job that has a browser already, and nothing else of perf', () => {
    const job = jobOf(main, 'staging-after-merge');
    const step = job.split('\n      - ').at(-1) ?? '';
    assert.match(step, /^name: The drag profile on staging, the baseline of main$/m);
    assert.match(step, /^ {10}PERF_ONLY: drag$/m);
    assert.match(step, /staging-checks\.sh" perf "\$REVISION" --out staging-checks$/m);
    assert.doesNotMatch(step, /--shard/);
    assert.match(job, /^ {6}&& needs\.publish\.outputs\.channel == 'main'$/m);
  });

  it('only allows preview jobs for the current PR head', () => {
    for (const id of ['preview', 'preview-ready']) {
      const definition = environmentJob(id);
      assert.match(definition, /^ {4}needs: preview-head$/m);
      assert.match(definition, /^ {4}if: needs\.preview-head\.outputs\.current == 'true'$/m);
    }
    assert.match(
      environmentJob('staging-checks-result'),
      /needs\.preview-head\.outputs\.current != 'false'/,
    );
  });

  it("asks the pull request's head commit, not its lagging ref, and distinguishes a superseded revision from a failed lookup", () => {
    const script = environmentJob('preview-head')
      .split('        run: |\n')[1]
      .replace(/^ {10}/gm, '');
    const bin = stubbed(
      'gh',
      `if [[ $* == 'api repos/o/r/git/ref/pull/42/head --jq .object.sha' ]]; then printf '%s\\n' "$STUB_LAGGING_REF"; exit 0; fi
[[ $* == 'api repos/o/r/pulls/42 --jq .head.sha' ]] || exit 2
[[ $STUB_HEAD != unavailable ]] || exit 23
printf '%s\\n' "$STUB_HEAD"`,
    );
    const revision = 'a'.repeat(40);
    const output = path.join(bin, 'output');
    const summary = path.join(bin, 'summary');
    const compareHead = (head) => {
      writeFileSync(output, '');
      writeFileSync(summary, '');
      const result = spawnSync('bash', ['-c', script], {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          GITHUB_REPOSITORY: 'o/r',
          PR_NUMBER: '42',
          REVISION: revision,
          GITHUB_OUTPUT: output,
          GITHUB_STEP_SUMMARY: summary,
          STUB_HEAD: head,
          STUB_LAGGING_REF: 'c'.repeat(40),
        },
      });
      return {
        code: result.status,
        output: readFileSync(output, 'utf8').trim(),
        summary: readFileSync(summary, 'utf8'),
      };
    };

    assert.deepEqual(
      compareHead(revision),
      { code: 0, output: 'current=true', summary: '' },
      'a pull request ref that still names the commit before must not skip the preview',
    );
    const outdated = compareHead('b'.repeat(40));
    assert.equal(outdated.code, 1, 'a superseded run fails, so its commit never shows green');
    assert.equal(outdated.output, 'current=false');
    assert.match(outdated.summary, /Preview skipped/);
    assert.deepEqual(compareHead('null'), { code: 1, output: '', summary: '' });
    assert.deepEqual(compareHead('unavailable'), { code: 23, output: '', summary: '' });

    writeFileSync(output, '');
    const push = spawnSync('bash', ['-c', script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        PR_NUMBER: '',
        REVISION: revision,
        GITHUB_OUTPUT: output,
      },
    });
    assert.equal(push.status, 0, 'a push to develop has no pull request: its preview runs');
    assert.equal(readFileSync(output, 'utf8').trim(), 'current=true');
  });

  it('publishes and previews pushes to develop only, never a pull request', () => {
    assert.match(develop, /^on:\n {2}push:\n {4}branches: \[develop\]\n\n/m);
    assert.match(
      main,
      /^on:\n {2}push:\n {4}branches: \[main\]\n {4}tags: \['v\*'\]\n {2}workflow_dispatch:\n\n/m,
    );
    assert.match(pr, /^on:\n {2}pull_request:\n\n/m);
    for (const id of ['publish', 'deploy', 'environment-checks', 'promote'])
      assert.doesNotMatch(pr, new RegExp(`^ {2}${id}:$`, 'm'));
    assert.match(jobOf(develop, 'publish'), /echo "tags=sha-\$\{revision:0:7\} develop"/);
    assert.doesNotMatch(develop, /^ {2}deploy:$/m);
  });

  it('keeps the checks a ruleset requires, under the same names, on every pull request', () => {
    for (const id of ['check', 'test-postgres', 'docker', 'chart', 'mutation-result']) {
      const job = jobOf(pr, id);
      assert.ok(job, `pr.yml has no job ${id}`);
      assert.doesNotMatch(job, /^ {4}name:/m, `a name: would rename the check ${id}`);
    }
  });

  it('promotes to main only after every check of develop passed, the preview included, and the checks beside it', () => {
    const promote = jobOf(develop, 'promote');
    assert.match(promote, /^ {4}needs: \[check, test-postgres, publish, environment-checks\]$/m);
    assert.match(
      promote,
      /needs\.check\.result == 'success' && needs\.test-postgres\.result == 'success'\n {6}&& needs\.publish\.result == 'success' && needs\.environment-checks\.result == 'success'/,
    );
    assert.match(promote, /node tools\/ci\/promote\.mjs "\$REVISION"$/m);
    for (const id of ['check', 'test-postgres', 'publish'])
      assert.doesNotMatch(jobOf(develop, id), /^ {4}needs:/m, `${id} waits for nothing`);
  });

  it('checks the bundle budget in a job of its own that nothing waits for, on develop and on a pull request', () => {
    for (const [file, workflow] of [
      ['develop.yml', develop],
      ['pr.yml', pr],
    ]) {
      const bundle = jobOf(workflow, 'bundle');
      assert.match(bundle, /^ {8}run: pnpm check:bundle$/m, `${file} checks the budget in bundle`);
      assert.doesNotMatch(
        jobOf(workflow, 'check'),
        /check:bundle/,
        `${file}: check leaves it to bundle`,
      );
      assert.doesNotMatch(
        workflow,
        /^ {4}needs: (?:bundle|\[[^\]]*\bbundle\b[^\]]*\])$/m,
        `${file}: nothing needs bundle`,
      );
    }
    assert.match(
      jobOf(pr, 'bundle'),
      /^ {4}if: \$\{\{ !cancelled\(\) && needs\.changes\.outputs\.scope != 'light' \}\}$/m,
    );
  });

  it("versions a chart by the run's id, which grows across workflows, not by its run number, which restarts with a file", () => {
    const deploy = readFileSync(new URL('../actions/deploy/action.yml', workflows), 'utf8');
    assert.match(deploy, /^ {8}version="0\.1\.0-\$CHANNEL\.\$GITHUB_RUN_ID"$/m);
    assert.doesNotMatch(deploy, /GITHUB_RUN_NUMBER|run_number/);
  });

  it('deploys production only after the checks on staging passed for the same commit', () => {
    const staging = jobOf(main, 'deploy');
    const production = jobOf(main, 'deploy-production');
    assert.match(staging, /^ {4}name: deploy \(staging\)$/m);
    assert.match(staging, /^ {4}environment:\n {6}name: staging$/m);
    assert.doesNotMatch(staging, /production|matrix/);
    assert.match(production, /^ {4}name: deploy \(production\)$/m);
    assert.match(production, /^ {4}environment:\n {6}name: production$/m);
    assert.match(production, /^ {4}needs: \[publish, staging-after-merge\]$/m);
    assert.match(
      production,
      /needs\.publish\.outputs\.channel == 'main'\n {6}&& needs\.staging-after-merge\.result == 'success'$/m,
    );
    assert.match(production, /^ {4}concurrency:\n {6}group: production\n {6}queue: max$/m);
    assert.match(jobOf(main, 'staging-after-merge'), /^ {4}needs: \[publish, deploy\]$/m);
    for (const [job, where] of [
      [staging, 'staging'],
      [production, 'production'],
    ]) {
      assert.match(job, /^ {6}- uses: \.\/\.github\/actions\/deploy$/m);
      assert.match(job, new RegExp(`^ {10}environment: ${where}$`, 'm'));
    }
    assert.doesNotMatch(main, /deploy \(\$\{\{ matrix\.environment \}\}\)|outputs\.environments/);
  });

  it('runs every job after publish, whatever the jobs beside it did', () => {
    const after = (workflow) =>
      (workflow.split('\njobs:\n')[1]?.split(/\n {2}(?=[a-z0-9-]+:\n)/) ?? []).filter((job) =>
        /^ {4}needs: (?:publish|\[[^\]]*\bpublish\b[^\]]*\])$/m.test(job),
      );
    const names = (jobs) => jobs.map((job) => job.split(':')[0]);
    assert.deepEqual(names(after(develop)), ['environment-checks', 'promote', 'visual-baseline']);
    assert.deepEqual(names(after(main)), [
      'deploy',
      'staging-after-merge',
      'deploy-production',
      'environment-checks',
    ]);
    for (const job of [...after(develop), ...after(main)])
      assert.match(
        job,
        /^ {4}if: (?:\$\{\{ |>-\n {6})?(?:!cancelled\(\)|always\(\))/m,
        `${job.split(':')[0]} has no status function, so a skipped job before it skips it`,
      );
    assert.match(
      jobOf(main, 'deploy'),
      /^ {4}if: \$\{\{ !cancelled\(\) && needs\.publish\.result == 'success' \}\}$/m,
    );
    assert.match(
      jobOf(main, 'staging-after-merge'),
      /needs\.publish\.result == 'success' && needs\.deploy\.result == 'success'\n\s+&& needs\.publish\.outputs\.channel == 'main'/,
    );
  });

  it("lists develop's changed files for the catalogue from git, which has no cap", () => {
    const action = readFileSync(new URL('../actions/staging-check/action.yml', workflows), 'utf8');
    assert.match(action, /node tools\/ci\/fetch\.mjs "\$REVISION" "\$CATALOG_SINCE"/);
    assert.match(action, /git diff --name-only "origin\/\$CATALOG_SINCE\.\.\.\$REVISION"/);
    assert.doesNotMatch(action, /\/compare\//);
  });

  it('reports the visual baseline on develop, and gates it everywhere else', () => {
    const checks = environmentJob('staging-checks');
    assert.match(
      checks,
      /VISUAL_BASELINE: \$\{\{ github\.ref == 'refs\/heads\/develop' && 'report' \|\| 'gate' \}\}/,
    );
  });
});
