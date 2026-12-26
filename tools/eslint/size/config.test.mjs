import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { FILES } from '../escapes/ratchet.mjs';
import { SIZE_RULES } from './index.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const eslint = new ESLint({ cwd: root });
const held = new ESLint({ cwd: root, applySuppressions: true });

const WEB_ONLY = ['size/max-component-lines', 'size/max-state'];

const levels = async (file, rules) => {
  const config = await eslint.calculateConfigForFile(`${root}/${file}`);
  return rules.map((rule) => config.rules?.[rule]?.[0] ?? 0);
};

const lintAs = async (file, code) => {
  const [result] = await held.lintText(code, { filePath: `${root}/${file}` });
  return result.messages.map((message) => message.ruleId);
};

const VIEWER = 'apps/web/src/home-viewer/Viewer.tsx';

describe('the size rules in the configuration', () => {
  it('are errors for the web app, tests too', async () => {
    for (const file of [VIEWER, 'apps/web/src/walk/WalkHud.tsx', 'apps/web/src/App.test.tsx'])
      assert.deepEqual(
        await levels(file, SIZE_RULES),
        SIZE_RULES.map(() => 2),
        file,
      );
  });

  it('hold the files, the complexity and the depth everywhere else, and components only in the web app', async () => {
    for (const file of [
      'apps/api/src/db/uses.ts',
      'packages/shared/src/catalog/effective.ts',
      'tools/check-bundle.mjs',
      '.claude/skills/my-home-environments/scripts/mobile-smoke.mjs',
      'apps/api/mutation/api-write.vitest.mts',
      'tools/ci/example.cts',
    ]) {
      const rules = SIZE_RULES.filter((rule) => !WEB_ONLY.includes(rule));
      assert.deepEqual(
        await levels(file, rules),
        rules.map(() => 2),
        file,
      );
      assert.deepEqual(
        await levels(file, WEB_ONLY),
        WEB_ONLY.map(() => 0),
        file,
      );
    }
  });

  it('are held by the one baseline of the escapes', () => {
    for (const rule of SIZE_RULES)
      assert.ok(FILES['eslint-suppressions.json'].includes(rule), rule);
  });
});

describe('the baseline on the repository', () => {
  const viewer = readFileSync(`${root}/${VIEWER}`, 'utf8');

  it('passes the viewer as it is', async () => {
    assert.deepEqual(await lintAs(VIEWER, viewer), []);
  });

  it('fails one more state in the viewer', async () => {
    const more = viewer.replace(
      /^(export (?:default )?function Viewer\([^)]*\)[^{]*\{\n)/m,
      '$1  const [another, setAnother] = useState(false);\n',
    );
    assert.notEqual(more, viewer);
    const found = await lintAs(VIEWER, more);
    assert.ok(found.includes('size/max-state'), found.join(' '));
  });
});
