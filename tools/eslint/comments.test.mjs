import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint, Linter } from 'eslint';
import {
  COMMENT_MESSAGE,
  COMMENT_RULES,
  REFERENCE,
  REFERENCE_MESSAGE,
  TITLE_MESSAGE,
  standaloneConfig,
} from './comments.mjs';

const linter = new Linter();
const lint = (code, filename) =>
  linter
    .verify(code, standaloneConfig, filename)
    .filter((message) => {
      assert.ok(!message.fatal, message.message);
      return COMMENT_RULES.includes(message.ruleId);
    })
    .map((message) => ({ line: message.line, rule: message.ruleId }));
const COMMENT = 'comments/no-comments';
const TITLE = 'comments/no-reference-title';

describe('the reference pattern', () => {
  it('finds issue and pull request references', () => {
    for (const text of [
      'fixed (#63)',
      'the wheel (#218 review)',
      '#7',
      'see PR 12',
      'PR #12',
      'pull request 40',
      'issue 9',
      'issues #9',
      'https://github.com/NNTin/my-home/issues/5',
      'https://github.com/NNTin/my-home/pull/5',
    ])
      assert.ok(REFERENCE.test(text), text);
  });

  it('leaves colours, ids and fragments alone', () => {
    for (const text of [
      'paints #fff',
      'border #1a2b3c',
      'black #000',
      'grey #123456',
      '#app > .panel',
      'https://example.org/page#section',
      'the step 2 of 3',
      'a primary button',
      '&#39; is a quote',
    ])
      assert.ok(!REFERENCE.test(text), text);
  });
});

describe('the comments that stay', () => {
  const clean = [
    [
      'a.ts',
      'const a = 1; // eslint-disable-next-line no-console -- the program prints\nconsole.log(a);',
    ],
    ['a.ts', '// eslint-disable-next-line react-hooks/exhaustive-deps -- runs once\nexport {};'],
    ['a.ts', '/// <reference types="vitest/config" />\nexport {};'],
    ['a.test.ts', '// @vitest-environment node\nexport {};'],
    ['a.test.ts', '/** @vitest-environment jsdom */\nexport {};'],
    ['a.ts', "export const m = import(/* @vite-ignore */ 'x');"],
    ['a.mjs', 'export const v = /* @__PURE__ */ Object.freeze({});'],
    ['a.mjs', '// @ts-check\nexport {};'],
    ['a.mjs', '#!/usr/bin/env node\nexport {};'],
    ['a.ts', '#!/usr/bin/env node\nexport {};'],
    ['a.mjs', '/** @type {number} */\nexport const n = 1;'],
    [
      'a.mjs',
      '/** @param {{ a: { b: string }[] }} options @returns {void} */\nexport const f = (options) => options;',
    ],
    [
      'a.mjs',
      '/**\n * @template T\n * @param {T[]} [list]\n * @returns {T | undefined}\n */\nexport const first = (list) => list?.[0];',
    ],
    ['a.js', "/** @typedef {import('x').Y} Y */\n/** @import { Z } from 'z' */\nexport {};"],
    [
      'a.ts',
      "export const re = /https?:\\/\\/x\\/\\/y/;\nexport const t = `/* not a comment */ ${re}`;\nexport const c = '#fff';",
    ],
  ];
  for (const [filename, code] of clean)
    it(`passes ${filename}: ${code.replaceAll('\n', ' ⏎ ')}`, () =>
      assert.deepEqual(lint(code, filename), []));
});

describe('the comments that fail, with their line', () => {
  const findings = [
    ['a.ts', 'export {};\n// The layers come first.', 2],
    ['a.ts', 'export {};\n\n// const old = 1;', 3],
    ['a.ts', '/* eslint-disable */\nexport {};', 1],
    ['a.ts', 'export {};\n// eslint-disable-next-line no-console', 2],
    ['a.ts', 'export {};\n// eslint-disable-next-line no-console, no-alert -- two rules', 2],
    ['a.ts', 'export {};\n// eslint-disable-next-line no-console -- see #12', 2],
    ['a.ts', 'export {};\n// prettier-ignore\nexport const a = [1,2];', 2],
    ['a.ts', '// @ts-ignore\nexport {};', 1],
    ['a.ts', 'export {};\n// @ts-expect-error\nexport const a = 1;', 2],
    ['a.ts', '// TODO: later\nexport {};', 1],
    ['a.ts', '/*\n * Copyright 2026, MIT licence.\n */\nexport {};', 1],
    [
      'a.mjs',
      '/**\n * The first item.\n * @param {number[]} list\n */\nexport const first = (list) => list[0];',
      1,
    ],
    [
      'a.mjs',
      '/** @param {number[]} list the items */\nexport const first = (list) => list[0];',
      1,
    ],
    ['a.ts', '/** @type {number} */\nexport const n = 1;', 1],
    ['a.ts', 'export {};\n/// <reference path="x" /> and more', 2],
    ['a.mjs', 'export {};\n// @ts-check', 2],
    ['a.tsx', 'export const A = () => <div>{/* a note */}</div>;', 1],
    ['a.mts', 'export const n: number = 1;\n// The layers come first.', 2],
    ['a.cts', 'const n: number = 1;\n// The layers come first.\nmodule.exports = n;', 2],
  ];
  for (const [filename, code, line] of findings)
    it(`reports ${filename} line ${line}: ${code.replaceAll('\n', ' ⏎ ')}`, () =>
      assert.deepEqual(lint(code, filename), [{ line, rule: COMMENT }]));

  it('reports with the message of the epic', () => {
    const [message] = linter.verify('// a note\n', standaloneConfig, 'a.ts');
    assert.equal(message.message, COMMENT_MESSAGE);
  });

  it('reports a comment that cites an issue or pull request with its own message', () => {
    const messages = (code) =>
      linter
        .verify(code, standaloneConfig, 'a.ts')
        .filter((message) => COMMENT_RULES.includes(message.ruleId))
        .map((message) => message.message);
    assert.deepEqual(messages('// the stair (#63)\nexport {};'), [REFERENCE_MESSAGE]);
    assert.deepEqual(messages('export {};\n// eslint-disable-next-line no-console -- see PR 12'), [
      REFERENCE_MESSAGE,
    ]);
    assert.deepEqual(messages('/* paints #fff */\nexport {};'), [COMMENT_MESSAGE]);
  });

  it('cannot be switched off by a directive', () => {
    const code = '/* eslint-disable comments/no-comments */\n// a note\nexport {};';
    assert.deepEqual(
      lint(code, 'a.ts').map((finding) => finding.line),
      [1, 2],
    );
  });
});

describe('the test titles', () => {
  const titled = (title) => `import { describe, it, test } from 'vitest';\n${title}`;

  it('reports a reference in each form of a test function', () => {
    const code = titled(
      [
        "it('keeps the step (#63)', () => {});",
        "test('the wheel turns (#218 review)', () => {});",
        "describe('the stair, PR 3', () => {});",
        "it.only('a', () => {}); it.skip(`b (#9)`, () => {});",
        "it.each([1])('turns %s (#10)', () => {});",
        "describe.each([1])('c', () => {}); test.todo('d issue 4');",
      ].join('\n'),
    );
    assert.deepEqual(lint(code, 'a.test.ts'), [
      { line: 2, rule: TITLE },
      { line: 3, rule: TITLE },
      { line: 4, rule: TITLE },
      { line: 5, rule: TITLE },
      { line: 6, rule: TITLE },
      { line: 7, rule: TITLE },
    ]);
  });

  it('passes a title without a reference', () => {
    const code = titled("it('paints #fff', () => {});\ndescribe('the #app root', () => {});");
    assert.deepEqual(lint(code, 'a.test.ts'), []);
  });

  it('reports with its own message', () => {
    const [message] = linter.verify("it('x (#5)', () => {});", standaloneConfig, 'a.test.mjs');
    assert.equal(message.message, TITLE_MESSAGE);
  });

  it('reads only test functions', () => {
    assert.deepEqual(lint("export const label = (s) => s;\nlabel('see #12');", 'a.mjs'), []);
  });
});

describe('the eslint runs of pnpm lint and the commit hook', () => {
  const repo = fileURLToPath(new URL('../..', import.meta.url));
  const manifest = JSON.parse(readFileSync(path.join(repo, 'package.json'), 'utf8'));
  const runs = {
    lint: manifest.scripts.lint.split('&&')[0],
    hook: manifest['lint-staged']['*.{js,mjs,cjs,ts,tsx,mts,cts}'][0],
  };
  const SOURCE = [
    "import { useEffect } from 'react';",
    'export function Probe({ value }: { value: number }) {',
    '  // a note',
    '  useEffect(() => {',
    '    console.log(value);',
    '  }, []);',
    '  return null;',
    '}',
  ].join('\n');

  for (const [name, command] of Object.entries(runs))
    it(`${name} shows every other warning and leaves the comments to the check`, async () => {
      assert.doesNotMatch(command, /--quiet/);
      const ruleConfig = Object.fromEntries(
        [...command.matchAll(/--rule '([^:']+):\s*(\w+)'/g)].map(([, rule, level]) => [
          rule,
          level,
        ]),
      );
      assert.deepEqual(Object.keys(ruleConfig).sort(), [...COMMENT_RULES].sort());
      const eslint = new ESLint({ cwd: repo, overrideConfig: { rules: ruleConfig } });
      const [result] = await eslint.lintText(SOURCE, {
        filePath: path.join(repo, 'apps/web/src/probe.tsx'),
      });
      const rules = result.messages.map((message) => message.ruleId);
      assert.ok(rules.includes('react-hooks/exhaustive-deps'), JSON.stringify(result.messages));
      assert.ok(!rules.some((rule) => COMMENT_RULES.includes(rule)), JSON.stringify(rules));
    });
});
