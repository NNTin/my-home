import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-skipped-test');

describe('waits/no-skipped-test', () => {
  it('fails a test left out or run alone, in every form', () => {
    for (const code of [
      "it.skip('walks the stair', () => {});",
      "it.only('walks the stair', () => {});",
      "it.todo('walks the stair');",
      "describe.skip('the walk', () => {});",
      "test.concurrent.only('walks', async () => {});",
      "describe.only('the walk', () => {});",
    ]) {
      const messages = lint(code, 'walk.test.ts');
      assert.equal(messages.length, 1, code);
      assert.match(messages[0], /^Every test runs: no \.skip, \.only or \.todo/);
    }
  });

  it('fails a retry in a test and in a vitest configuration', () => {
    assert.match(lint("it('walks', { retry: 2 }, () => {});", 'walk.test.ts')[0], /^No retry:/);
    assert.match(
      lint('export default defineConfig({ test: { retry: 3 } });', 'vitest.config.ts')[0],
      /^No retry:/,
    );
  });

  it('passes a test that runs on a condition, and every plain test', () => {
    for (const code of [
      "it.skipIf(!process.env.DATABASE_URL)('survives postgres terminating idle pool clients', async () => {});",
      "it.each([1, 2])('walks %i m', () => {});",
      "describe('the walk', () => { it('walks', () => {}); });",
      'const plan = { skip: true };',
    ])
      assert.deepEqual(lint(code, 'walk.test.ts'), [], code);
  });
});
