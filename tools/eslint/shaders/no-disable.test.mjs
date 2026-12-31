import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-disable');
const directive = (rest) => ['/', '/ eslint-', 'disable-next-line ', rest].join('');

describe('shaders/no-disable', () => {
  it('fails a directive that names the rule', () => {
    const code = `${directive('shaders/registered')}\nexport const a = 1;`;
    const messages = lint(code, 'apps/web/src/scene/glowPass.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^shaders\/registered cannot be disabled/);
  });

  it('passes a directive for another rule', () => {
    const code = `${directive('no-console')}\nconsole.log(1);`;
    assert.deepEqual(lint(code, 'apps/web/src/scene/glowPass.ts'), []);
  });
});
