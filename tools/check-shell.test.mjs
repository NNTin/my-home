// @ts-check
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  HELD,
  heldFiles,
  LIMIT,
  OTHER,
  otherFiles,
  otherRemovals,
  problems,
} from './check-shell.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ENV_STATUS_BEFORE_THE_FIX = `#!/usr/bin/env bash
run=$(gh run list --workflow ci.yml --branch main --limit 1 --json databaseId,status,conclusion,url)
IFS=$'\\t' read -r id status conclusion url < <(jq -r '.[0] | [.databaseId, .status, .conclusion, .url] | @tsv' <<<"$run")
`;

const ENV_STATUS_AS_MERGED = `#!/usr/bin/env bash
fields() { jq -r "[$(IFS=, && echo "$*")] | map(. // \\"\\" | tostring) | join(\\"\\\\u001f\\")"; }
IFS=$'\\x1f' read -r id url < <(fields .databaseId .url <<<"$run")
`;

const LAUNCHER = `#!/usr/bin/env bash
exec "$(dirname "\${BASH_SOURCE[0]}")/node.sh" env-status "$@"
`;

describe('the shell check', () => {
  it('fails the env-status that read tab-separated fields, before and after its fix, on every way it parsed', () => {
    const before = problems('env-status.sh', ENV_STATUS_BEFORE_THE_FIX);
    assert.equal(before.length, 3, before.join('\n'));
    assert.match(
      before.join('\n'),
      /env-status\.sh:3: splits fields with IFS: put the logic in a typed module/,
    );
    assert.match(before.join('\n'), /env-status\.sh:3: reads more than one field with read -r/);
    assert.match(before.join('\n'), /env-status\.sh:3: parses JSON with jq/);
    const merged = problems('env-status.sh', ENV_STATUS_AS_MERGED);
    assert.ok(merged.some((line) => line.startsWith('env-status.sh:2: parses JSON with jq')));
    assert.ok(merged.some((line) => line.startsWith('env-status.sh:3: splits fields with IFS')));
  });

  it('passes the launcher that replaced it, and names the module to use in every message', () => {
    assert.deepEqual(problems('env-status.sh', LAUNCHER), []);
    for (const line of problems('a.sh', ENV_STATUS_BEFORE_THE_FIX))
      assert.match(
        line,
        /src\/commands\/ started by scripts\/node\.sh.*tools\/ with its \.test\.mjs/,
      );
  });

  it(`fails a script of more than ${LIMIT} lines, and not one of ${LIMIT}`, () => {
    /** @param {number} count */
    const of = (count) => `${Array.from({ length: count }, () => 'true').join('\n')}\n`;
    assert.deepEqual(problems('a.sh', of(LIMIT)), []);
    assert.match(
      problems('a.sh', of(LIMIT + 1))[0] ?? '',
      new RegExp(`a\\.sh: ${LIMIT + 1} lines, more than ${LIMIT}`),
    );
  });

  it('fails awk, sed -n and parsed curl output, and leaves a download, one read and a comment alone', () => {
    for (const line of [
      'awk \'$1 == "version:" { print $2 }\' Chart.yaml',
      "version=$(sed -n 's/^version: //p' Chart.yaml)",
      'status=$(curl -sS -o /dev/null -w "%{http_code}" "$url")',
      'curl -fsS "$url" | grep -q ok',
      'read -r -a parts first second <<<"$line"',
    ])
      assert.equal(problems('a.sh', `${line}\n`).length, 1, line);
    for (const line of [
      'curl -fsSL --retry 3 -o "$dir/$archive" "https://example.org/$archive"',
      'read -r answer',
      '# jq and awk are not used here',
      'echo "$sha256  $dir/$archive" | sha256sum -c -',
    ])
      assert.deepEqual(problems('a.sh', `${line}\n`), [], line);
  });

  it('fails a shell script that deletes or purges a photo or a photo request, or empties the trash', () => {
    for (const line of [
      'curl -X DELETE "$base/photos/$id"',
      'curl -XDELETE "$base/photo-requests/$id"',
      'curl --request DELETE "$base/photos/$id"',
      'curl --request=DELETE "$base/photos/$id"',
      'exec "$(dirname "$0")/site-curl.sh" staging "/api/photos/$1" -X DELETE',
      'exec "$(dirname "$0")/site-curl.sh" staging "/api/photos/$1/purge" -X POST',
      'api "/api/homes/home/trash/empty" -X POST',
    ]) {
      const found = problems('a.sh', `${line}\n`);
      assert.equal(found.length, 1, line);
      assert.match(found[0] ?? '', /the only removal is Api\.remove in .*src\/client\/api\.ts/);
    }
  });

  it('passes the removal of placements and notes, and an option that only names a request', () => {
    for (const line of [
      'uapi "$(base)/placements/${args[0]}?version=$version" -X DELETE',
      'uapi "/api/notes/${args[0]}" -X DELETE',
      '--request) add_query requestId "${2:?}" && shift 2 ;;',
      '# never curl -X DELETE a photo',
    ])
      assert.deepEqual(problems('a.sh', `${line}\n`), [], line);
  });

  it('fails a file of any other type in a skill that deletes or purges a photo, as the grep of main did', () => {
    for (const line of [
      'urllib.request.Request(f"{base}/api/photos/{photo}", method="DELETE")',
      "requests.request('DELETE', f'{base}/api/photo-requests/{id}')",
      'urlopen(f"{base}/api/photos/{photo}/purge")',
      '{ "route": "/api/homes/home/trash/empty" }',
    ]) {
      const found = otherRemovals('measure.py', `${line}\n`);
      assert.equal(found.length, 1, line);
      assert.match(found[0] ?? '', /^measure\.py:1: .*the only removal is Api\.remove/);
    }
    for (const line of [
      'urllib.request.Request(f"{base}/api/notes/{note}", method="DELETE")',
      'removed = method == "DELETE"',
      '{"visual-diff": 4}',
    ])
      assert.deepEqual(otherRemovals('measure.py', `${line}\n`), [], line);
  });

  it('scans every non-shell, non-linted file of the skills, and finds nothing in them as they are', () => {
    assert.ok(OTHER.test('.claude/skills/my-home-photo-modelling/scripts/measure.py'));
    assert.ok(!OTHER.test('.claude/skills/my-home-environments/tests/measure.test.sh'));
    const files = otherFiles(root);
    assert.ok(files.includes('.claude/skills/my-home-photo-modelling/scripts/measure.py'));
    assert.ok(files.includes('.claude/skills/my-home-environments/scripts/shard-weights.json'));
    assert.ok(!files.some((file) => /\.(?:sh|mjs|ts)$/.test(file)));
    assert.deepEqual(
      files.flatMap((file) => otherRemovals(file, readFileSync(path.join(root, file), 'utf8'))),
      [],
    );
  });

  it('holds the scripts of the skills and of tools/, not the shell tests', () => {
    assert.ok(HELD.test('tools/android/sign.sh'));
    assert.ok(HELD.test('.claude/skills/my-home-environments/scripts/env-status.sh'));
    assert.ok(!HELD.test('.claude/skills/my-home-environments/tests/help.test.sh'));
    assert.ok(!HELD.test('apps/android/gradlew.sh'));
  });

  it('finds nothing in the scripts as they are', () => {
    const files = heldFiles(root);
    assert.ok(files.length > 30);
    assert.deepEqual(
      files.flatMap((file) => problems(file, readFileSync(path.join(root, file), 'utf8'))),
      [],
    );
  });
});
