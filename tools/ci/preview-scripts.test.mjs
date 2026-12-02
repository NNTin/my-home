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
  const wait = (answers, env = {}) => {
    const bin = stubbed(
      'curl',
      `n=$(cat "$STUB_DIR/n" 2>/dev/null || echo 0); echo $((n + 1)) >"$STUB_DIR/n"
IFS='|' read -r -a answers <<<"$STUB_ANSWERS"
echo "$*" >>"$STUB_DIR/args"
answer=\${answers[$((n < \${#answers[@]} ? n : \${#answers[@]} - 1))]}
[[ $answer != down ]] || exit 6
echo "$answer"`,
    );
    const result = run('preview-wait.sh', ['pr-7-2-ci.example.org'], bin, {
      PREVIEW_WAIT_SLEEP: '0',
      STUB_ANSWERS: answers.join('|'),
      ...env,
    });
    return { ...result, asked: readFileSync(path.join(bin, 'args'), 'utf8') };
  };

  it('waits for the record and asks Cloudflare’s resolver, not the runner’s', () => {
    const waited = wait(['down', '{"Status":3}', '{"Status":0,"Answer":[{"data":"192.0.2.1"}]}']);
    assert.equal(waited.code, 0);
    assert.match(waited.out, /resolves \(try 3\)/);
    assert.match(
      waited.asked,
      /cloudflare-dns\.com\/dns-query\?name=pr-7-2-ci\.example\.org&type=A/,
    );
  });

  it('fails when the record never comes, naming the job to look at', () => {
    const waited = wait(['{"Status":3}'], { PREVIEW_WAIT_TRIES: '2' });
    assert.equal(waited.code, 1);
    assert.match(waited.out, /has no DNS record after 0 s: the preview job of this run/);
  });

  it('needs the host', () => {
    assert.equal(run('preview-wait.sh', [], stubbed('curl', 'exit 0')).code, 2);
  });
});
