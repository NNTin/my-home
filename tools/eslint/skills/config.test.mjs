import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { skills } from './index.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const eslint = new ESLint({ cwd: root });
const RULES = Object.keys(skills.rules).map((rule) => `skills/${rule}`);
const level = async (file, rule) =>
  (await eslint.calculateConfigForFile(path.join(root, file))).rules?.[rule]?.[0] ?? 0;
const tracked = (pattern) =>
  execFileSync('git', ['ls-files', '--', pattern], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);

const sources = tracked('.claude/skills/*/src/**/*.ts').filter(
  (file) => !file.endsWith('.test.ts'),
);
const browserScripts = tracked('.claude/skills/*/scripts/*.mjs');

describe('the skills rules in the configuration', () => {
  it('are errors for every source of the skills, and the client alone may parse, fetch and start programs', async () => {
    assert.ok(sources.length > 40);
    for (const file of sources)
      for (const rule of RULES) {
        const throughClient = rule.endsWith('-through-client');
        const expected = throughClient && file.includes('/src/client/') ? 0 : 2;
        assert.equal(await level(file, rule), expected, `${file}: ${rule}`);
      }
  });

  it('hold the browser scripts to no photo delete, and leave the tests to their fixtures', async () => {
    for (const file of browserScripts) {
      assert.equal(await level(file, 'skills/no-photo-delete'), 2, file);
      assert.equal(await level(file, 'skills/no-disable'), 2, file);
    }
    assert.equal(
      await level(
        '.claude/skills/my-home-environments/src/ci/ci.test.ts',
        'skills/io-through-client',
      ),
      0,
    );
  });

  it('find nothing in the skills as they are', async () => {
    const results = await eslint.lintFiles(
      [...sources, ...browserScripts].map((file) => path.join(root, file)),
    );
    const found = results.flatMap((result) =>
      result.messages
        .filter((message) => message.ruleId?.startsWith('skills/'))
        .map(
          (message) => `${path.relative(root, result.filePath)}:${message.line} ${message.ruleId}`,
        ),
    );
    assert.deepEqual(found, []);
  });
});
