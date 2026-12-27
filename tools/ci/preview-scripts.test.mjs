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
  const ci = readFileSync(new URL('ci.yml', workflows), 'utf8');
  const environment = readFileSync(new URL('environment-checks.yml', workflows), 'utf8');
  const environmentJob = (id) => environment.split(`\n  ${id}:\n`)[1]?.split(/\n {2}\S/)[0] ?? '';

  it('queues the reusable workflow after publishing images and keeps the preview jobs inside it', () => {
    const caller = ci.split('\n  environment-checks:\n')[1]?.split(/\n {2}\S/)[0] ?? '';
    assert.match(caller, /^ {4}needs: \[changes, publish, deploy\]$/m);
    assert.match(caller, /^ {4}uses: \.\/\.github\/workflows\/environment-checks\.yml$/m);
    assert.match(caller, /\n {4}concurrency:\n {6}group: .*'my-home-preview'.*\n {6}queue: max\n/);
    for (const id of ['preview', 'preview-ready', 'staging-checks', 'staging-checks-result']) {
      const definition = new RegExp(`^ {2}${id}:$`, 'm');
      assert.match(environment, definition);
      assert.doesNotMatch(ci, definition);
    }
  });

  it('only adds the MCP app shard when the published revision has its smoke test', () => {
    assert.match(
      ci,
      /\[\[ -x \.claude\/skills\/my-home-environments\/scripts\/mcp-app-smoke\.sh \]\]/,
    );
    assert.match(ci, /mcp-app-smoke: \$\{\{ needs\.publish\.outputs\.mcp-app-smoke \}\}/);
    const smokeLists = /inputs\.mcp-app-smoke == 'true' && '(\[[^']+\])' \|\| '(\[[^']+\])'/.exec(
      environment,
    );
    assert.ok(smokeLists);
    assert.deepEqual(JSON.parse(smokeLists[1]), [...JSON.parse(smokeLists[2]), 'mcp-app']);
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
    assert.match(environmentJob('staging-checks'), /^ {4}needs: \[preview-ready, perf\]$/m);
    const nightly = readFileSync(new URL('nightly-staging.yml', workflows), 'utf8');
    const night = nightly.split('\n  perf:\n')[1]?.split(/\n {2}\S/)[0] ?? '';
    assert.match(night, /^ {6}max-parallel: 1$/m);
    assert.match(night, /^ {8}shard: \[1\/2, 2\/2\]$/m);
  });

  it('profiles a drag on staging after a merge, in the job that has a browser already, and nothing else of perf', () => {
    const job = ci.split('\n  staging-after-merge:\n')[1]?.split(/\n {2}\S/)[0] ?? '';
    const step = job.split('\n      - ').at(-1) ?? '';
    assert.match(step, /^name: The drag profile on staging, the baseline of main$/m);
    assert.match(step, /^ {10}PERF_ONLY: drag$/m);
    assert.match(step, /staging-checks\.sh" perf "\$REVISION" --out staging-checks$/m);
    assert.doesNotMatch(step, /--shard/);
    assert.match(job, /^ {6}&& needs\.publish\.outputs\.target == 'main'$/m);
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
    const publish = ci.split('\n  publish:\n')[1]?.split(/\n {2}\S/)[0] ?? '';
    assert.match(
      publish,
      /github\.event_name != 'pull_request' && github\.event_name != 'merge_group'/,
    );
    assert.match(publish, /\[ "\$channel" = develop \] && target=preview/);
    assert.match(ci, /^ {4}branches: \[main, develop\]$/m);
  });

  it('promotes to main only after every check of develop passed, the preview included', () => {
    const promote = ci.split('\n  promote:\n')[1]?.split(/\n {2}\S/)[0] ?? '';
    assert.match(promote, /^ {4}needs: \[publish, environment-checks\]$/m);
    assert.match(promote, /github\.ref == 'refs\/heads\/develop'/);
    assert.match(
      promote,
      /needs\.publish\.result == 'success' && needs\.environment-checks\.result == 'success'/,
    );
    assert.match(promote, /node tools\/ci\/promote\.mjs "\$REVISION"$/m);
  });

  it('runs every job after publish on a promoted push too, where the jobs before publish are skipped', () => {
    const jobs = ci.split('\njobs:\n')[1]?.split(/\n {2}(?=[a-z0-9-]+:\n)/) ?? [];
    const afterPublish = jobs.filter((job) =>
      /^ {4}needs: (?:publish|\[[^\]]*\bpublish\b[^\]]*\])$/m.test(job),
    );
    assert.deepEqual(
      afterPublish.map((job) => job.split(':')[0]),
      ['deploy', 'staging-after-merge', 'environment-checks', 'promote', 'visual-baseline'],
    );
    for (const job of afterPublish)
      assert.match(
        job,
        /^ {4}if: (?:\$\{\{ |>-\n {6})?(?:!cancelled\(\)|always\(\))/m,
        `${job.split(':')[0]} has no status function, so a skipped check before publish skips it`,
      );
    const condition = (/** @type {string} */ id) =>
      (jobs.find((job) => job.startsWith(`${id}:`)) ?? '').split('\n    runs-on:')[0] ?? '';
    assert.match(
      condition('deploy'),
      /needs\.publish\.result == 'success' && needs\.publish\.outputs\.target != 'preview'/,
    );
    assert.match(
      condition('staging-after-merge'),
      /needs\.publish\.result == 'success' && needs\.deploy\.result == 'success'\n\s+&& needs\.publish\.outputs\.target == 'main'/,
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
