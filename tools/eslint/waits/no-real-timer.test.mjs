import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-real-timer');

const POOL_SLEPT_AFTER_THE_KILL = `
it.skipIf(!process.env.DATABASE_URL)('survives postgres terminating idle pool clients', async () => {
  await ctx.database.ping();
  const killer = await createTestApp();
  await killer.database.db.execute(sql\`select pg_terminate_backend(pid) from pg_stat_activity\`);
  await new Promise((resolve) => setTimeout(resolve, 200));
  const res = await ctx.app.inject({ method: 'GET', url: '/api/health' });
  expect(res.statusCode).toBe(200);
});
`;

const POOL_WAITS_FOR_ITS_ERROR = `
it.skipIf(!process.env.DATABASE_URL)('survives postgres terminating idle pool clients', async () => {
  await ctx.database.ping();
  const errors = vi.spyOn(ctx.app.log, 'error');
  const killer = await createTestApp();
  await killer.database.db.execute(sql\`select pg_terminate_backend(pid) from pg_stat_activity\`);
  await vi.waitFor(() => expect(errors).toHaveBeenCalledWith(expect.anything(), 'idle postgres client error'));
  const res = await ctx.app.inject({ method: 'GET', url: '/api/health' });
  expect(res.statusCode).toBe(200);
});
`;

const APP_TEST_SLEPT = `
it('shows the home', async () => {
  render(app());
  await new Promise((r) => setTimeout(r, 300));
  expect(screen.getByRole('main')).toBeVisible();
});
`;

describe('waits/no-real-timer', () => {
  it('fails the health test as it slept 200 ms after killing the idle clients', () => {
    const messages = lint(POOL_SLEPT_AFTER_THE_KILL, 'health.test.ts');
    assert.equal(messages.length, 1);
    assert.match(
      messages[0],
      /^A test does not wait for real time: .*vi\.useFakeTimers\(\).*vi\.waitFor/,
    );
  });

  it('passes the same test waiting for the pool to report the killed client', () => {
    assert.deepEqual(lint(POOL_WAITS_FOR_ITS_ERROR, 'health.test.ts'), []);
  });

  it('fails the app test as it slept before it looked', () => {
    assert.equal(lint(APP_TEST_SLEPT, 'App.test.tsx').length, 1);
  });

  it('fails a real timer on any owner, and leaves a fake clock and fake timers alone', () => {
    for (const code of [
      'window.setTimeout(run, 5);',
      'globalThis.setInterval(tick, 16);',
      'setInterval(f, 1);',
    ])
      assert.equal(lint(code, 'a.test.ts').length, 1, code);
    for (const code of [
      'const clock = { setTimeout: (run, ms) => queue.push([run, ms]) };',
      'const clock = { setTimeout(run, ms) { return queue.push([run, ms]); } };',
      'vi.useFakeTimers(); vi.advanceTimersByTime(300);',
      'scope.after(300, run);',
    ])
      assert.deepEqual(lint(code, 'a.test.ts'), [], code);
  });
});
