import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { RATCHETED_RULES, TYPE_AWARE_RULES } from './index.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const eslint = new ESLint({ cwd: root });
const held = new ESLint({ cwd: root, applySuppressions: true });
const typed = new ESLint({ cwd: root, overrideConfigFile: `${root}/eslint.types.config.js` });

const TYPESCRIPT_ONLY = [
  'escapes/no-double-cast',
  'escapes/no-non-null',
  'escapes/no-caught-cast',
  '@typescript-eslint/consistent-type-assertions',
];

const levels = async (file, rules) => {
  const config = await eslint.calculateConfigForFile(`${root}/${file}`);
  return rules.map((rule) => config.rules?.[rule]?.[0] ?? 0);
};

const lintAs = async (file, code) => {
  const [result] = await held.lintText(code, { filePath: `${root}/${file}` });
  return result.messages.map((message) => message.ruleId);
};

describe('the ratcheted rules in the configuration', () => {
  it('have the type-aware set as errors for the web app, the api, its tests, the shared package and the skills', async () => {
    for (const file of [
      'apps/web/src/home-viewer/Viewer.tsx',
      'apps/api/src/db/client.ts',
      'apps/api/test/mcp.test.ts',
      'packages/shared/src/catalog/effective.ts',
      '.claude/skills/my-home-environments/src/client/curl.ts',
    ]) {
      const config = await typed.calculateConfigForFile(`${root}/${file}`);
      assert.deepEqual(
        TYPE_AWARE_RULES.map((rule) => config.rules?.[rule]?.[0] ?? 0),
        TYPE_AWARE_RULES.map(() => 2),
        file,
      );
    }
  });

  it('are errors for the TypeScript of the apps, the shared package and the skills, tests too', async () => {
    for (const file of [
      'apps/api/src/db/client.ts',
      'apps/api/test/mcp.test.ts',
      'apps/web/src/compass/Compass.tsx',
      'apps/web/src/render-mode/still.test.ts',
      'packages/shared/src/catalog/effective.ts',
      '.claude/skills/my-home-environments/src/client/curl.ts',
    ])
      assert.deepEqual(
        await levels(file, RATCHETED_RULES),
        RATCHETED_RULES.map(() => 2),
        file,
      );
  });

  it('are errors for .mts and .cts as for .ts, the parse cast outside tests too', async () => {
    for (const file of ['apps/web/mutation/web-save.vitest.mts', 'tools/ci/example.cts'])
      assert.deepEqual(
        await levels(file, [...RATCHETED_RULES, 'escapes/no-parse-cast']),
        [...RATCHETED_RULES, 'escapes/no-parse-cast'].map(() => 2),
        file,
      );
    assert.deepEqual(await levels('tools/ci/example.test.cts', ['escapes/no-parse-cast']), [0]);
  });

  it('hold the end of an exception in the scripts too, and leave casts to TypeScript', async () => {
    assert.deepEqual(await levels('tools/check-bundle.mjs', ['escapes/exception']), [2]);
    assert.deepEqual(
      await levels('tools/check-bundle.mjs', TYPESCRIPT_ONLY),
      TYPESCRIPT_ONLY.map(() => 0),
    );
  });

  it('are read with their baselines by pnpm lint, and the baseline is held in CI', () => {
    const { scripts } = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));
    assert.match(scripts.lint, /^eslint \. /);
    assert.doesNotMatch(scripts.lint, /pass-on-unpruned-suppressions|suppress-all|suppress-rule/);
    assert.match(
      scripts.lint,
      /eslint -c eslint\.types\.config\.js [^&]*--suppressions-location eslint-suppressions\.types\.json/,
    );
    assert.match(scripts.lint, /node tools\/eslint\/escapes\/ratchet\.mjs &&/);
    for (const group of [
      'apps/web/src .claude/skills',
      'apps/api/src apps/api/test',
      'packages/shared/src',
    ])
      assert.ok(
        scripts.lint.includes(
          `eslint -c eslint.types.config.js ${group} --suppressions-location eslint-suppressions.types.json`,
        ),
        group,
      );
    const ci = readFileSync(`${root}/.github/workflows/ci.yml`, 'utf8');
    assert.match(ci, /node tools\/eslint\/escapes\/ratchet\.mjs --diff "\$BASE" "\$HEAD"/);
  });
});

const COPIED_CAST = '  const controls = useThree((s) => s.controls) as unknown as Controls | null;';

describe('the baseline on the repository', () => {
  it('passes the compass and the inspector as they are', async () => {
    for (const file of [
      'apps/web/src/compass/Compass.tsx',
      'apps/web/src/piece-page/Inspector.tsx',
    ])
      assert.deepEqual(await lintAs(file, readFileSync(`${root}/${file}`, 'utf8')), [], file);
  });

  it('fails the controls cast of the compass and the inspector copied into a third file', async () => {
    const third = [
      "import { useThree } from '@react-three/fiber';",
      'type Controls = { update: () => void };',
      'export function useControlsTarget() {',
      COPIED_CAST,
      '  return controls;',
      '}',
      '',
    ].join('\n');
    assert.deepEqual(await lintAs('apps/web/src/compass/useControlsTarget.ts', third), [
      'escapes/no-double-cast',
    ]);
  });
});
