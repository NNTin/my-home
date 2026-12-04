import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-non-null');

const SAMPLES_ASSERTED = `
export const at = (points: Point[], i: number, seconds: number) => {
  return { samples: points[i]!.samples, seconds };
};
`;

const SAMPLES_CHECKED = `
export const at = (points: Point[], i: number, seconds: number) => {
  const point = points[i];
  if (point === undefined) throw new Error(\`No measured point \${i}\`);
  return { samples: point.samples, seconds };
};
`;

describe('escapes/no-non-null', () => {
  it('fails the measurement that asserted its point was there', () => {
    const messages = lint(SAMPLES_ASSERTED, 'a.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^A `!` claims the value is there without checking it/);
    assert.match(messages[0], /`\?\.` and `\?\?`/);
  });

  it('passes the same code that checks the point', () => {
    assert.deepEqual(lint(SAMPLES_CHECKED, 'a.ts'), []);
  });

  it('leaves a negation and an inequality alone', () => {
    assert.deepEqual(lint('const a = !b && c !== d;', 'a.ts'), []);
  });
});
