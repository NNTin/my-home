import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-caught-cast');

const MESSAGE_OF_ANY_THROW = `
export async function readHomeFile(file: string) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    throw new Error(\`Cannot read home file \${file}: \${(err as Error).message}\`, { cause: err });
  }
}
`;

const MESSAGE_OF_AN_ERROR_ONLY = `
export async function readHomeFile(file: string) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(\`Cannot read home file \${file}: \${reason}\`, { cause: err });
  }
}
`;

describe('escapes/no-caught-cast', () => {
  it('fails the caught value cast to an Error for its message', () => {
    const messages = lint(MESSAGE_OF_ANY_THROW, 'a.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^A caught value is `unknown`/);
    assert.match(messages[0], /err instanceof Error \? err\.message : String\(err\)/);
  });

  it('passes the same code narrowing it with instanceof', () => {
    assert.deepEqual(lint(MESSAGE_OF_AN_ERROR_ONLY, 'a.ts'), []);
  });

  it('fails a caught value cast in a nested function, and leaves other names alone', () => {
    const nested = 'try { f(); } catch (e) { g(() => (e as Failure).code); }';
    assert.equal(lint(nested, 'a.ts').length, 1);
    const other = 'const on = (e: Event) => (e as CustomEvent).detail;';
    assert.deepEqual(lint(other, 'a.ts'), []);
    const shadowed = 'try { f(); } catch (e) { g((e: Event) => (e as CustomEvent).detail); }';
    assert.deepEqual(lint(shadowed, 'a.ts'), []);
  });
});
