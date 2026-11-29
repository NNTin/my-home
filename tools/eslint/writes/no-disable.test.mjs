import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-disable');

describe('writes/no-disable', () => {
  it('fails a disable of a writes rule, in every form', () => {
    for (const comment of [
      '// eslint-disable-next-line writes/only-in-save-path',
      '/* eslint-disable writes/only-in-write-module */',
      '// eslint-disable-line no-console, writes/no-status-literals -- only here',
    ]) {
      const messages = lint(`${comment}\nconst a = 1;`);
      assert.equal(messages.length, 1, comment);
      assert.match(messages[0], /^writes\/[a-z-]+ cannot be disabled/);
    }
  });

  it('passes a disable of another rule and a comment that only names one', () => {
    assert.deepEqual(lint('// eslint-disable-next-line no-console\nconsole.log(1);'), []);
    assert.deepEqual(lint('// see writes/only-in-save-path\nconst a = 1;'), []);
  });
});
