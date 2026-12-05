import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('max-lines');

const lines = (count) =>
  Array.from({ length: count }, (_, i) => `export const v${i} = ${i};`).join('\n');

describe('size/max-lines', () => {
  it('fails a file past 400 lines of code once per line past the limit', () => {
    const messages = lint(lines(403), 'apps/web/src/walk/a.ts');
    assert.equal(messages.length, 3);
    assert.match(messages[0], /^This file has 403 lines of code, more than 400/);
    assert.match(messages[0], /owner hook/);
  });

  it('counts neither blank lines nor comments', () => {
    const padded = `${lines(400)}\n\n\n// a\n/* b\n c */\n`;
    assert.deepEqual(lint(padded, 'apps/web/src/walk/a.ts'), []);
  });

  it('gives a test 800 lines', () => {
    assert.deepEqual(lint(lines(800), 'apps/web/src/walk/a.test.ts'), []);
    assert.equal(lint(lines(801), 'apps/web/src/walk/a.test.ts').length, 1);
    assert.equal(lint(lines(801), 'apps/web/src/test/fake.ts').length, 1);
    assert.equal(lint(lines(401), 'apps/web/src/test/fake.ts').length, 0);
  });

  it('counts a template literal over many lines as code', () => {
    const code = `${lines(399)}\nexport const t = \`\na\nb\n\`;`;
    assert.equal(lint(code, 'a.ts').length, 3);
  });
});
