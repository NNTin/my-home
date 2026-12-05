import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('complexity');

const branches = (count) =>
  Array.from({ length: count }, (_, i) => `  if (mode === ${i}) return ${i};`).join('\n');

describe('size/complexity', () => {
  it('fails a function past 20 once per point past the limit', () => {
    const messages = lint(`export function pick(mode) {\n${branches(21)}\n  return -1;\n}`);
    assert.equal(messages.length, 2);
    assert.match(messages[0], /^`pick` has a complexity of 22, more than 20/);
    assert.match(messages[0], /reducer of its owner module/);
  });

  it('passes a function of 20', () => {
    assert.deepEqual(lint(`export function pick(mode) {\n${branches(19)}\n}`), []);
  });

  it('counts the branches of JSX, and gives each nested function its own count', () => {
    const jsx = Array.from({ length: 20 }, (_, i) => `{a${i} && <b />}`).join('');
    assert.equal(lint(`const View = () => <div>${jsx}</div>;`).length, 1);
    const nested = `function outer() {\n${branches(10)}\n  const inner = () => {\n${branches(10)}\n  };\n}`;
    assert.deepEqual(lint(nested), []);
  });
});
