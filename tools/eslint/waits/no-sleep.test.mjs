import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-sleep');

const APP_TEST_SLEPT = `
it('shows the home', async () => {
  render(<App />);
  await new Promise((r) => setTimeout(r, 300));
  expect(screen.getByRole('main')).toBeVisible();
});
`.replace('<App />', 'app()');

const APP_TEST_WAITS_FOR_THE_HOME = `
it('shows the home', async () => {
  render(app());
  expect(await screen.findByRole('main')).toBeVisible();
});
`;

describe('waits/no-sleep', () => {
  it('fails the app test as it slept before it looked', () => {
    const messages = lint(APP_TEST_SLEPT);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^No sleep: .*until\(\) of waits\.mjs.*watchDuring/);
  });

  it('passes the same test waiting for what it looks for', () => {
    assert.deepEqual(lint(APP_TEST_WAITS_FOR_THE_HOME), []);
  });

  it('fails every shape of a sleep, and leaves a promise without a timer alone', () => {
    for (const code of [
      'await new Promise((resolve) => setTimeout(resolve, 0));',
      'await new Promise((done) => window.setTimeout(done, 50));',
      'await new Promise(function (r) { setTimeout(() => r(), 10); });',
    ])
      assert.equal(lint(code).length, 1, code);
    assert.deepEqual(
      lint('let release; const held = new Promise((resolve) => (release = resolve));'),
      [],
    );
  });
});
