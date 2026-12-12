import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-parse-cast');

const KEPT_RUNS_TRUSTED = `
const kept = (JSON.parse(sessionStorage.getItem(KEPT) ?? 'null') as Kept | null) ?? { runs: [] };
`;

const KEPT_RUNS_PARSED = `
const kept = storedValue(readStored(KEPT, KeptRuns, 'session'))?.value ?? { runs: [] };
`;

describe('escapes/no-parse-cast', () => {
  it('fails the kept runs read back from session storage by a cast', () => {
    const messages = lint(KEPT_RUNS_TRUSTED, 'a.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^`JSON\.parse\(…\) as` trusts stored or received text/);
    assert.match(messages[0], /readStored/);
    assert.match(messages[0], /docs\/escapes\.md/);
  });

  it('passes the kept runs read through their schema', () => {
    assert.deepEqual(lint(KEPT_RUNS_PARSED, 'a.ts'), []);
  });

  it('fails each form of the cast, and leaves a parse into unknown alone', () => {
    assert.equal(lint('const a = JSON.parse(text) as Recording;', 'a.ts').length, 1);
    assert.equal(lint('const a = <Recording>JSON.parse(text);', 'a.ts').length, 1);
    assert.equal(lint('const a = JSON.parse(text) as typeof b;', 'a.ts').length, 1);
    for (const code of [
      'const a = JSON.parse(text) as unknown;',
      'const a: unknown = JSON.parse(text);',
      'const a = Schema.parse(JSON.parse(text));',
      'const a = other.parse(text) as Recording;',
    ])
      assert.deepEqual(lint(code, 'a.ts'), [], code);
  });
});
