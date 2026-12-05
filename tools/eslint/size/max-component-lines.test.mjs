import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('max-component-lines');

const body = (count) => Array.from({ length: count }, (_, i) => `  const v${i} = ${i};`).join('\n');

describe('size/max-component-lines', () => {
  it('fails a component past 150 lines of code once per line past the limit', () => {
    const messages = lint(`export function Viewer() {\n${body(150)}\n}`);
    assert.equal(messages.length, 2);
    assert.match(messages[0], /^`Viewer` has 152 lines of code, more than 150/);
    assert.match(messages[0], /owner hook/);
  });

  it('passes a component within the limit', () => {
    assert.deepEqual(lint(`export function Viewer() {\n${body(148)}\n}`), []);
  });

  it('holds a hook and a memo component, and leaves a plain function alone', () => {
    assert.equal(lint(`export const useWalk = () => {\n${body(149)}\n};`).length, 1);
    assert.equal(lint(`const Panel = memo(function () {\n${body(149)}\n});`).length, 1);
    assert.deepEqual(lint(`export function buildWalls() {\n${body(300)}\n}`), []);
  });
});
