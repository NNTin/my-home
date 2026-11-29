import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-polling-loop');

const MAP_TAP_POLLED = `
let placed = await figure();
for (const deadline = Date.now() + 3000; !atStair(placed) && Date.now() < deadline;) {
  await page.waitForTimeout(100);
  placed = await figure();
}
`;

const PAD_POLLED = `
const deadline = Date.now() + 20_000;
while (Date.now() < deadline && !(await done())) await page.waitForTimeout(250);
`;

const RESTED_IN_THREE_TRIES = `
let calm = await draws();
let rested = false;
for (let tries = 0; tries < 3 && !rested; tries++) {
  await page.waitForTimeout(2000);
  const now = await draws();
  rested = now === calm;
  calm = now;
}
`;

const STEERED_BY_THE_NEXT_FIGURE = `
for (let step = 0; step < STEER_STEPS; step++) {
  const f = await figure();
  if (Math.hypot(tx - f.x, tz - f.z) < reach) break;
  await page.mouse.move(cx + kx, cy + ky);
  const shown = await until(page, 'the next figure', figureCondition(moved, f), undefined, {
    timeout: TIMEOUT.REACTS,
  }).then(() => true, () => false);
  if (!shown) break;
}
`;

describe('waits/no-polling-loop', () => {
  it('fails the map tap of the walk smoke as it polled the figure to a deadline', () => {
    const messages = lint(MAP_TAP_POLLED);
    assert.equal(messages.length, 1);
    assert.match(
      messages[0],
      /^No hand-made polling loop: .*until\(\) or figureAt\(\) of waits\.mjs/,
    );
  });

  it('fails the pad polled to a deadline and the mobile smoke resting in three tries', () => {
    assert.equal(lint(PAD_POLLED).length, 1);
    assert.equal(lint(RESTED_IN_THREE_TRIES).length, 1);
  });

  it('fails a loop to a deadline that awaits anything, and a loop around a sleep', () => {
    assert.equal(lint('while (Date.now() < end) { await check(); }').length, 1);
    assert.equal(
      lint('for (const x of xs) await new Promise((r) => setTimeout(r, 10));').length,
      1,
    );
  });

  it('passes a controller that waits for the next state at each step, and a plain loop', () => {
    assert.deepEqual(lint(STEERED_BY_THE_NEXT_FIGURE), []);
    assert.deepEqual(lint('for (const id of ids) await open(id);'), []);
    assert.deepEqual(lint('const started = Date.now(); for (const id of ids) log(id);'), []);
    assert.deepEqual(
      lint(
        'for (const a of actions) { await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000)); }',
      ),
      [],
    );
  });
});
