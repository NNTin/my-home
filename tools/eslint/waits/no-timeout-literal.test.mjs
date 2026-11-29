import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-timeout-literal');

const CATALOGUE_ON_A_TIGHT_BUDGET = `
await press(page.locator(\`\${CARD}[data-type-id="furniture.bed"]\`));
await page.getByRole('heading', { level: 1, name: /Bed/ }).waitFor({ timeout: 15_000 });
check(\`\${label}: a card opens its piece page\`, path(page) === PIECE, page.url());
await page.goBack();
await heading.waitFor({ timeout: 15_000 });
`;

const CATALOGUE_WITH_NAMED_TIMEOUTS = `
await press(page.locator(\`\${CARD}[data-type-id="furniture.bed"]\`));
const opened = await shows(page.getByRole('heading', { level: 1, name: /Bed/ }));
check(\`\${label}: a card opens its piece page\`, opened && path(page) === PIECE, page.url());
await page.goBack();
await heading.waitFor({ timeout: TIMEOUT.APPEARS });
`;

describe('waits/no-timeout-literal', () => {
  it('fails the catalogue smoke as it was on its tight 15 s budgets', () => {
    const messages = lint(CATALOGUE_ON_A_TIGHT_BUDGET);
    assert.equal(messages.length, 2);
    assert.match(
      messages[0],
      /^Name the timeout: TIMEOUT\.PAGE.*timeouts\.mjs, scaled by MY_HOME_SLOW/,
    );
  });

  it('passes the same steps with the named timeouts', () => {
    assert.deepEqual(lint(CATALOGUE_WITH_NAMED_TIMEOUTS), []);
  });

  it('fails a number in any form, and leaves other numbers and a named timeout alone', () => {
    for (const code of [
      'await page.goto(url, { timeout: 60000 });',
      "await page.goto(url, { 'timeout': 60_000 });",
      'await page.goto(url, { timeout: 60 * 1000 });',
    ])
      assert.equal(lint(code).length, 1, code);
    for (const code of [
      'await page.goto(url, { timeout });',
      'await page.goto(url, { timeout: TIMEOUT.PAGE * 2 });',
      'const box = { width: 390, height: 844 };',
    ])
      assert.deepEqual(lint(code), [], code);
  });
});
