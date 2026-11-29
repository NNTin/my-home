import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-fixed-wait');

const MAP_TAP_POLLED = `
let placed = await figure();
for (const deadline = Date.now() + 3000; !atStair(placed) && Date.now() < deadline;) {
  await page.waitForTimeout(100);
  placed = await figure();
}
`;

const MAP_TAP_WAITS_FOR_THE_FIGURE = `
await figureAt(page, 'at the stair', (f, [foot]) => Math.hypot(f.x - foot[0], f.z - foot[1]) < 0.5, [foot], {
  timeout: TIMEOUT.REACTS,
});
const placed = await figure();
`;

describe('waits/no-fixed-wait', () => {
  it('fails the map tap of the walk smoke as it polled the figure', () => {
    const messages = lint(MAP_TAP_POLLED);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^No fixed wait: .*figureAt.*watchDuring/);
  });

  it('passes the map tap that waits for the figure to stand still at the stair', () => {
    assert.deepEqual(lint(MAP_TAP_WAITS_FOR_THE_FIGURE), []);
  });

  it('fails a fixed wait on any receiver', () => {
    for (const code of [
      'await focused.waitForTimeout(1500);',
      'await s.page.waitForTimeout(600);',
      'await page?.waitForTimeout(80);',
      "await page['waitForTimeout'](80);",
    ])
      assert.equal(lint(code).length, 1, code);
  });
});
