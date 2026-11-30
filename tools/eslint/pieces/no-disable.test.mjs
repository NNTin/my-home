import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-disable');
const directive = (rest) => ['/', '/ eslint-', 'disable-next-line ', rest].join('');

describe('pieces/no-disable', () => {
  it('fails a directive that names one of the rules', () => {
    const messages = lint(`${directive('pieces/pure')}\nconst a = Math.random();`, 'index.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^pieces\/pure cannot be disabled/);
  });

  it('passes a directive for another rule', () => {
    assert.deepEqual(lint(`${directive('no-console')}\nconsole.log(1);`, 'index.ts'), []);
  });
});
