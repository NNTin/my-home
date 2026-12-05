import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('max-depth');

describe('size/max-depth', () => {
  it('fails a block nested five deep', () => {
    const code = `function f(xs) { for (const x of xs) { if (x) { while (x.a) { try { if (x.b) g(); } catch {} } } } }`;
    const messages = lint(code, 'a.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^This block is nested 5 deep, more than 4: return early/);
  });

  it('passes four deep, an else-if chain, and a nested function that starts again', () => {
    assert.deepEqual(
      lint('function f(x) { if (x) { if (x.a) { if (x.b) { if (x.c) g(); } } } }', 'a.ts'),
      [],
    );
    assert.deepEqual(
      lint(
        'function f(x) { if (a) {} else if (b) {} else if (c) {} else if (d) {} else if (e) {} }',
        'a.ts',
      ),
      [],
    );
    assert.deepEqual(
      lint(
        'function f(x) { if (x) { if (x.a) { xs.map(() => { if (b) { if (c) { if (d) {} } } }); } } }',
        'a.ts',
      ),
      [],
    );
  });
});
