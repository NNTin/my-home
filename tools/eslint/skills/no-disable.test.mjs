import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-disable');

describe('skills/no-disable', () => {
  it('fails a disable of a skills rule, with or without a reason', () => {
    for (const comment of [
      '// eslint-disable-next-line skills/json-through-client',
      '/* eslint-disable skills/no-photo-delete */',
      '// eslint-disable-line no-console, skills/io-through-client -- the client is slow',
    ])
      assert.equal(lint(`${comment}\nconst a = 1;`).length, 1, comment);
  });

  it('passes a disable of another rule', () => {
    assert.deepEqual(lint('// eslint-disable-next-line no-console\nconst a = 1;'), []);
  });
});
