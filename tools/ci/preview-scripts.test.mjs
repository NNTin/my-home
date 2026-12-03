import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

function stubbed(tool, script) {
  const bin = mkdtempSync(path.join(tmpdir(), 'preview-stub-'));
  writeFileSync(path.join(bin, tool), `#!/usr/bin/env bash\n${script}\n`);
  chmodSync(path.join(bin, tool), 0o755);
  return bin;
}

function run(script, args, bin, env = {}) {
  const result = spawnSync('bash', [path.join(here, script), ...args], {
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, STUB_DIR: bin, ...env },
    encoding: 'utf8',
  });
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

const SINCE = '2026-12-02T10:00:00Z';
const job = (name, status, conclusion = null, startedAt = '2026-12-02T10:01:00Z') => ({
  name,
  status,
  conclusion,
  started_at: startedAt,
});
const check = (n, status, conclusion) =>
  job(`environment-checks / staging-checks (mobile ${n}/4)`, status, conclusion);
const before = (n, conclusion = 'success') =>
  job(
    `environment-checks / staging-checks (mobile ${n}/4)`,
    'completed',
    conclusion,
    '2026-12-02T09:30:00Z',
  );
const gate = (status, conclusion, startedAt) =>
  job('environment-checks / preview-ready', status, conclusion, startedAt);
const listed = (...list) =>
  JSON.stringify({ jobs: [job('check', 'completed', 'success'), ...list] });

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

  it('checks the live PR ref and distinguishes a superseded revision from a failed lookup', () => {
    const script = environmentJob('preview-head')
      .split('        run: |\n')[1]
      .replace(/^ {10}/gm, '');
    const bin = stubbed(
      'gh',
      `[[ $* == 'api repos/o/r/git/ref/pull/42/head --jq .object.sha' ]] || exit 2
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
        },
      });
      return {
        code: result.status,
        output: readFileSync(output, 'utf8').trim(),
        summary: readFileSync(summary, 'utf8'),
      };
    };

    assert.deepEqual(compareHead(revision), { code: 0, output: 'current=true', summary: '' });
    const outdated = compareHead('b'.repeat(40));
    assert.equal(outdated.code, 0);
    assert.equal(outdated.output, 'current=false');
    assert.match(outdated.summary, /Preview skipped/);
    assert.deepEqual(compareHead('null'), { code: 1, output: '', summary: '' });
    assert.deepEqual(compareHead('unavailable'), { code: 23, output: '', summary: '' });
  });
});

describe('preview-hold.sh', () => {
  const hold = (answers, env = {}) => {
    const bin = stubbed(
      'gh',
      `echo "$*" >>"$STUB_DIR/args"
if [[ $2 != */jobs* ]]; then echo "$STUB_SINCE"; exit 0; fi
n=$(cat "$STUB_DIR/n" 2>/dev/null || echo 0); echo $((n + 1)) >"$STUB_DIR/n"
[[ $3 == --jq && $# -eq 4 ]] || { echo "gh api takes --jq and one filter, got: $*" >&2; exit 2; }
jq -r "$4" <"$STUB_DIR/answer-$((n < STUB_COUNT ? n : STUB_COUNT - 1)).json"`,
    );
    answers.forEach((answer, n) => writeFileSync(path.join(bin, `answer-${n}.json`), answer));
    const result = run('preview-hold.sh', [], bin, {
      GITHUB_REPOSITORY: 'o/r',
      RUN_ID: '7',
      RUN_ATTEMPT: '2',
      PREVIEW_HOLD_SLEEP: '0',
      PREVIEW_HOLD_SECONDS: '20',
      STUB_SINCE: SINCE,
      STUB_COUNT: String(answers.length),
      ...env,
    });
    const asked = readFileSync(path.join(bin, 'args'), 'utf8').trim().split('\n');
    return { ...result, asked, polls: asked.filter((line) => line.includes('/jobs')).length };
  };

  it('waits for the gate, then for every check of this run attempt, and returns when all passed', () => {
    const held = hold([
      listed(gate('in_progress')),
      listed(gate('completed', 'success')),
      listed(gate('completed', 'success'), check(1, 'queued'), check(2, 'queued')),
      listed(
        gate('completed', 'success'),
        check(1, 'completed', 'success'),
        check(2, 'in_progress'),
      ),
      listed(
        gate('completed', 'success'),
        check(1, 'completed', 'success'),
        check(2, 'completed', 'success'),
      ),
    ]);
    assert.equal(held.code, 0, held.out);
    assert.match(held.out, /the 2 checks of this attempt have finished/);
    assert.equal(held.polls, 5);
    assert.match(
      held.asked[0],
      /repos\/o\/r\/actions\/runs\/7\/attempts\/2 --jq \.run_started_at$/,
    );
    assert.match(held.asked[1], /repos\/o\/r\/actions\/runs\/7\/attempts\/2\/jobs/);
  });

  it('fails with a check that failed, so that re-running the failed jobs builds the preview again', () => {
    const held = hold([
      listed(
        gate('completed', 'success'),
        check(1, 'completed', 'success'),
        check(2, 'completed', 'failure'),
      ),
    ]);
    assert.equal(held.code, 3);
    assert.match(held.out, /1 of the 2 checks did not pass/);
    assert.match(held.out, /Re-run failed jobs/);
  });

  it('after a re-run of the failed jobs, does not take the checks of the attempt before for its own', () => {
    const earlierGate = gate('completed', 'success', '2026-12-02T09:20:00Z');
    const held = hold([
      listed(earlierGate, before(1), before(2), before(3, 'failure'), check(4, 'queued')),
      listed(earlierGate, before(1), before(2), before(3, 'failure'), check(4, 'in_progress')),
      listed(
        earlierGate,
        before(1),
        before(2),
        before(3, 'failure'),
        check(4, 'completed', 'success'),
      ),
    ]);
    assert.equal(held.code, 0, held.out);
    assert.equal(held.polls, 3);
    assert.match(held.out, /the 1 checks of this attempt have finished/);
  });

  it('releases at once when this attempt only built the preview again, and when the gate failed', () => {
    const alone = hold([
      listed(gate('completed', 'success', '2026-12-02T09:20:00Z'), before(1), before(2)),
    ]);
    assert.equal(alone.code, 0, alone.out);
    assert.equal(alone.polls, 1);
    const skipped = job(
      'environment-checks / staging-checks (${{ matrix.check }})',
      'completed',
      'skipped',
    );
    const failedGate = hold([
      listed(gate('in_progress')),
      listed(gate('completed', 'failure'), skipped),
    ]);
    assert.equal(failedGate.code, 3);
    assert.equal(failedGate.polls, 2);
  });

  it('keeps holding while the jobs cannot be listed', () => {
    const held = hold([
      'not json',
      listed(gate('completed', 'success'), check(1, 'completed', 'success')),
    ]);
    assert.equal(held.code, 0, held.out);
    assert.equal(held.polls, 2);
  });

  it('gives up at its limit and says to make the checks faster, never the limit longer', () => {
    const held = hold(
      [
        listed(
          gate('completed', 'success'),
          check(1, 'in_progress'),
          check(2, 'completed', 'success'),
        ),
      ],
      { PREVIEW_HOLD_SECONDS: '0' },
    );
    assert.equal(held.code, 1);
    assert.match(held.out, /1 of 2 checks were still running after 0 s/);
    assert.match(held.out, /split it into more shards/);
  });
});

describe('preview-wait.sh', () => {
  const wait = (args, { dns = [], live = [], pages = [], env = {} }) => {
    const bin = stubbed(
      'curl',
      `kind=dns; [[ "$*" != *"/api/health/live"* ]] || kind=live
n=$(cat "$STUB_DIR/$kind" 2>/dev/null || echo 0); echo $((n + 1)) >"$STUB_DIR/$kind"
list=$STUB_DNS; [[ $kind == dns ]] || list=$STUB_LIVE
IFS='|' read -r -a answers <<<"$list"
echo "$kind $*" >>"$STUB_DIR/args"
answer=\${answers[$((n < \${#answers[@]} ? n : \${#answers[@]} - 1))]}
[[ $answer != down ]] || exit 22
echo "$answer"`,
    );
    writeFileSync(
      path.join(bin, 'site-curl'),
      `#!/usr/bin/env bash
n=$(cat "$STUB_DIR/page" 2>/dev/null || echo 0); echo $((n + 1)) >"$STUB_DIR/page"
IFS='|' read -r -a answers <<<"$STUB_PAGES"
echo "page $PREVIEW_HOST $*" >>"$STUB_DIR/args"
answer=\${answers[$((n / 2 < \${#answers[@]} ? n / 2 : \${#answers[@]} - 1))]}
[[ $answer != down ]] || exit 22
[[ $2 == /commit.txt ]] && echo "\${answer% *}" || echo "\${answer#* }"
`,
    );
    chmodSync(path.join(bin, 'site-curl'), 0o755);
    const result = run('preview-wait.sh', args, bin, {
      PREVIEW_WAIT_INTERVAL: '0',
      PREVIEW_WAIT_STEADY: '1',
      SITE_CURL: path.join(bin, 'site-curl'),
      STUB_DNS: dns.join('|'),
      STUB_LIVE: live.join('|'),
      STUB_PAGES: pages.join('|'),
      GH_TOKEN: '',
      ...env,
    });
    return { ...result, asked: readFileSync(path.join(bin, 'args'), 'utf8') };
  };
  const host = 'home-pr-7-2.example.org';
  const resolved = '{"Status":0,"Answer":[{"data":"192.0.2.1"}]}';
  const stating = (commit, release) => JSON.stringify({ commit, release });

  it('waits for the record and asks Cloudflare’s resolver, not the runner’s', () => {
    const waited = wait([host], { dns: ['down', '{"Status":3}', resolved] });
    assert.equal(waited.code, 0);
    assert.match(waited.out, /time {2}preview\/dns \d+ s/);
    assert.match(
      waited.asked,
      /cloudflare-dns\.com\/dns-query\?name=home-pr-7-2\.example\.org&type=A/,
    );
    assert.doesNotMatch(waited.asked, /health\/live/);
  });

  it('then waits until the api and the page state the commit and the release through the tunnel', () => {
    const waited = wait([host, 'abc', 'r1'], {
      dns: [resolved],
      live: ['down', stating('old', 'r0'), stating('abc', 'r0'), stating('abc', 'r1')],
      pages: ['down', 'abc r0', 'abc r1'],
      env: { GH_TOKEN: 'token' },
    });
    assert.equal(waited.code, 0);
    assert.match(waited.out, /https:\/\/home-pr-7-2\.example\.org answers as abc, release r1/);
    for (const step of ['dns', 'api', 'page', 'public']) {
      assert.match(waited.out, new RegExp(`time {2}preview/${step} \\d+ s`));
    }
    assert.equal(waited.asked.split('\n').filter((line) => line.startsWith('live ')).length, 4);
    assert.match(waited.asked, /page home-pr-7-2\.example\.org preview \/commit\.txt/);
    assert.match(waited.asked, /page home-pr-7-2\.example\.org preview \/release\.txt/);
  });

  it('asks the page only with a token for the site', () => {
    const waited = wait([host, 'abc', 'r1'], { dns: [resolved], live: [stating('abc', 'r1')] });
    assert.equal(waited.code, 0);
    assert.doesNotMatch(waited.asked, /^page /m);
  });

  it('gives up at its deadline and says what it last saw', () => {
    const never = wait([host], { dns: ['{"Status":3}'], env: { PREVIEW_WAIT_SECONDS: '0' } });
    assert.equal(never.code, 1);
    assert.match(never.out, /has no DNS record after 0 s\. Last seen: 0 DNS answers/);
    const wrong = wait([host, 'abc', 'r1'], {
      dns: [resolved],
      live: [stating('old', 'r0')],
      env: { PREVIEW_WAIT_SECONDS: '0' },
    });
    assert.equal(wrong.code, 1);
    assert.match(
      wrong.out,
      /its api does not state abc as r1 after 0 s\. Last seen: the api stated \{"commit":"old","release":"r0"\}/,
    );
  });

  it('starts no check on one good answer: the api answers several times in a row', () => {
    const good = stating('abc', 'r1');
    const waited = wait([host, 'abc', 'r1'], {
      dns: [resolved],
      live: [good, good, 'down', good, stating('abc', 'r0'), good, good, good],
      env: { PREVIEW_WAIT_STEADY: '3' },
    });
    assert.equal(waited.code, 0);
    assert.equal(waited.asked.split('\n').filter((line) => line.startsWith('live ')).length, 8);
  });

  it('fails when the api never answers steadily within the deadline', () => {
    const good = stating('abc', 'r1');
    const waited = wait([host, 'abc', 'r1'], {
      dns: [resolved],
      live: [good, 'down', good, 'down', good, 'down', good, 'down'],
      env: { PREVIEW_WAIT_STEADY: '2', PREVIEW_WAIT_SECONDS: '0' },
    });
    assert.equal(waited.code, 1);
    assert.match(waited.out + waited.err, /2 times in a row/);
  });

  it('needs the host, and the commit with its release', () => {
    const bin = stubbed('curl', 'exit 0');
    assert.equal(run('preview-wait.sh', [], bin).code, 2);
    assert.equal(run('preview-wait.sh', [host, 'abc'], bin).code, 2);
  });
});
