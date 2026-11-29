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
    rules: { 'hud/no-style-colour': 'error' },
  },
];
const lint = (code) =>
  linter.verify(code, config, 'a.tsx').map((message) => {
    assert.ok(!message.fatal, message.message);
    return message.message;
  });

describe('hud/no-style-colour', () => {
  it('fails a colour of its own in a style prop, naming the :root values', () => {
    for (const code of [
      "<div style={{ color: '#1d1a4a' }} />",
      "<div style={{ background: 'rgb(255 95 168 / 0.4)' }} />",
      '<div style={{ borderColor: `hsl(240 50% 50%)` }} />',
      "<div style={{ color: on ? 'white' : 'var(--sk-ink)' }} />",
    ]) {
      const messages = lint(code);
      assert.equal(messages.length, 1, code);
      assert.match(
        messages[0],
        /in a style prop is a colour of its own: name a --sk-\* or --hud-\* value/,
      );
    }
  });

  it('passes a :root value, a size and a style without colours', () => {
    for (const code of [
      "<div style={{ color: 'var(--sk-ink)', border: 'var(--hud-line)' }} />",
      "<div style={{ width: '12px', whiteSpace: 'nowrap', transition: 'transform 0.2s' }} />",
      '<div style={{ left: `${x}px` }} />',
      "<div style={style} className='a' />",
      "<color attach='background' args={['#cfdde8']} />",
    ])
      assert.deepEqual(lint(code), [], code);
  });
});
