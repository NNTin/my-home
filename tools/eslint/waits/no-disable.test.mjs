import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-disable');

describe('waits/no-disable', () => {
  it('fails every form of a directive that names a waits rule', () => {
    for (const code of [
      '// eslint-disable-next-line waits/no-fixed-wait -- the app has no state for it\nawait page.waitForTimeout(500);',
      'await page.waitForTimeout(500); // eslint-disable-line waits/no-fixed-wait',
      '/* eslint-disable waits/no-timeout-literal */\nf();',
      '// eslint-disable-next-line no-console, waits/no-polling-loop\nf();',
    ]) {
      const messages = lint(code);
      assert.equal(messages.length, 1, code);
      assert.match(messages[0], /^A waits rule cannot be disabled/);
    }
  });

  it('leaves a directive for another rule alone', () => {
    assert.deepEqual(lint('// eslint-disable-next-line no-console -- a reason\nf();'), []);
  });
});
