import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('exception', { escapesToday: '2026-12-04' });

const WITHOUT_END = `
// eslint-disable-next-line no-console -- the program prints
console.log(1);
`;

const WITH_END = `
// eslint-disable-next-line no-console -- the program prints; until 2027-01-31, approved by the owner
console.log(1);
`;

describe('escapes/exception', () => {
  it('fails a disable with a reason but no end', () => {
    const messages = lint(WITHOUT_END, 'a.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^An eslint-disable is an exception with an end/);
    assert.match(messages[0], /at most 90 days ahead/);
  });

  it('passes the same disable with an end and the approval', () => {
    assert.deepEqual(lint(WITH_END, 'a.ts'), []);
    assert.deepEqual(lint(WITH_END, 'a.mjs'), []);
  });

  it('fails it after its date, naming the rule', () => {
    const messages = linting('exception', { escapesToday: '2027-02-01' })(WITH_END, 'a.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^This exception ended on 2027-01-31: fix what no-console reports/);
  });

  it('fails an end too far ahead, a date that is no date, and the other forms', () => {
    for (const code of [
      '// eslint-disable-next-line no-console -- a; until 2027-06-01, approved by the owner\nf();',
      '// eslint-disable-next-line no-console -- a; until 2027-13-45, approved by the owner\nf();',
      '// eslint-disable-next-line no-console -- a; until 2027-01-31\nf();',
      'f(); // eslint-disable-line no-console -- a; until 2027-01-31, approved by the owner',
      '/* eslint-disable no-console -- a; until 2027-01-31, approved by the owner */\nf();',
      '// eslint-disable-next-line\nf();',
    ])
      assert.equal(lint(code, 'a.ts').length, 1, code);
  });

  it('fails any disable of the hooks, the layers, the escapes, the comments and the size rules', () => {
    for (const rule of [
      'react-hooks/exhaustive-deps',
      'import-layers/order',
      'escapes/no-double-cast',
      'comments/no-comments',
      'size/max-state',
    ]) {
      const code = `// eslint-disable-next-line ${rule} -- a; until 2027-01-31, approved by the owner\nf();`;
      const messages = lint(code, 'a.ts');
      assert.equal(messages.length, 1, rule);
      assert.match(messages[0], new RegExp(`^${rule} is never disabled`));
    }
  });

  it('leaves other comments alone', () => {
    assert.deepEqual(lint('// a note about eslint-disable\nf();', 'a.ts'), []);
  });
});
