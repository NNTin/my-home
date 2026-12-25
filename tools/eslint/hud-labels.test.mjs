import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { hud } from './hud-colours.mjs';

const linter = new Linter();
const config = [
  {
    files: ['**/*.tsx'],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { hud },
    rules: { 'hud/no-emoji-label': 'error', 'hud/no-browser-box': 'error' },
  },
];
const lint = (code) =>
  linter.verify(code, config, 'a.tsx').map((message) => {
    assert.ok(!message.fatal, message.message);
    return message.message;
  });

describe('hud/no-emoji-label', () => {
  it('fails an emoji in a label, a prop or a template, naming it', () => {
    for (const [code, emoji] of [
      ['<p>📌 A request</p>', '📌'],
      ['<FileInput icon="📱" />', '📱'],
      ['const label = `🗑 Trash (${count})`;', '🗑'],
      ["const text = on ? '🖼 Gallery' : 'Gallery';", '🖼'],
    ]) {
      const messages = lint(code);
      assert.equal(messages.length, 1, code);
      assert.match(messages[0], new RegExp(`^${emoji} is an emoji`));
      assert.match(messages[0], /HudIcon/);
    }
  });

  it('passes words, arrows and the marks of ordinary text', () => {
    for (const code of [
      '<p>Take photo</p>',
      '<a>← Catalogue</a>',
      '<a>Open the page ↗</a>',
      "const keys = { ArrowUp: '↑', sep: ' · ', done: '✓', more: '…', word: 'ドン' };",
      '<p>© the owner, 12 m²</p>',
    ])
      assert.deepEqual(lint(code), [], code);
  });
});

describe('hud/no-browser-box', () => {
  it('fails the browser’s confirm, alert and prompt, with or without window', () => {
    for (const code of [
      "if (window.confirm('Sure?')) go();",
      "confirm('Sure?');",
      "globalThis.alert('Done');",
      "const name = window.prompt('Name');",
    ]) {
      const messages = lint(code);
      assert.equal(messages.length, 1, code);
      assert.match(messages[0], /ask\(\) of hud\/ask/);
    }
  });

  it('passes a function of the file with such a name, and other calls', () => {
    for (const code of [
      'const confirm = () => true; confirm();',
      "ask({ title: 'Sure?', confirm: 'Yes' });",
      'draft.confirm();',
    ])
      assert.deepEqual(lint(code), [], code);
  });
});
