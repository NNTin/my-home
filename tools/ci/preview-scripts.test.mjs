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
    assert.match(
      caller,
      /\n {4}concurrency:\n {6}group: .*'my-home-pr-preview'.*\n {6}queue: max\n/,
    );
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
  });
});
