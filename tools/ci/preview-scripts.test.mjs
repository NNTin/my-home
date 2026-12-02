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

const jobs = (...statuses) =>
  JSON.stringify(`${statuses.length} ${statuses.filter((s) => s !== 'completed').length}`).slice(
    1,
    -1,
  );

describe('preview-hold.sh', () => {
  const hold = (answers, env = {}) => {
    const bin = stubbed(
      'gh',
      `n=$(cat "$STUB_DIR/n" 2>/dev/null || echo 0); echo $((n + 1)) >"$STUB_DIR/n"
IFS='|' read -r -a answers <<<"$STUB_ANSWERS"
echo "$*" >>"$STUB_DIR/args"
echo "\${answers[$((n < \${#answers[@]} ? n : \${#answers[@]} - 1))]}"`,
    );
    const result = run('preview-hold.sh', [], bin, {
      GITHUB_REPOSITORY: 'o/r',
      RUN_ID: '7',
      RUN_ATTEMPT: '2',
      PREVIEW_HOLD_SLEEP: '0',
      STUB_ANSWERS: answers.join('|'),
      ...env,
    });
    return { ...result, asked: readFileSync(path.join(bin, 'args'), 'utf8') };
  };

  it('returns once every check of this run attempt has finished', () => {
    const held = hold([
      jobs(),
      jobs('queued', 'queued'),
      jobs('completed', 'in_progress'),
      jobs('completed', 'completed'),
    ]);
    assert.equal(held.code, 0);
    assert.match(held.out, /all 2 checks have finished/);
    assert.equal(held.asked.trim().split('\n').length, 4);
    assert.match(held.asked, /repos\/o\/r\/actions\/runs\/7\/attempts\/2\/jobs/);
  });

  it('gives up at its limit and says to make the checks faster, never the limit longer', () => {
    const held = hold([jobs('in_progress', 'completed')], { PREVIEW_HOLD_SECONDS: '0' });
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

  it('needs the host, and the commit with its release', () => {
    const bin = stubbed('curl', 'exit 0');
    assert.equal(run('preview-wait.sh', [], bin).code, 2);
    assert.equal(run('preview-wait.sh', [host, 'abc'], bin).code, 2);
  });
});
