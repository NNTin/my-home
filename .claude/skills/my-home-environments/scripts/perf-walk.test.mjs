import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  ACTOR_WALK_MS,
  orderShortWalk,
  shortWalk,
  traceActors,
  WALK_POLL_MS,
  walkLine,
  walkOf,
} from './perf-walk.mjs';

const ENGINE_SHORT_TRIP_MS = 12_000;
const SLOWEST_STRETCH = 120_000 / 45_000;

afterEach(() => {
  delete globalThis.window;
  delete globalThis.document;
  delete globalThis.MutationObserver;
});

function dom(value = 'still') {
  const state = { value, watchers: new Set() };
  globalThis.document = { documentElement: { getAttribute: () => state.value } };
  globalThis.MutationObserver = class {
    constructor(run) {
      this.run = run;
    }
    observe(_target, options) {
      assert.deepEqual(options.attributeFilter, ['data-app-actors']);
      state.watchers.add(this.run);
    }
    disconnect() {
      state.watchers.delete(this.run);
    }
  };
  globalThis.window = {};
  const set = (next) => {
    state.value = next;
    for (const run of state.watchers) run();
  };
  return { state, set };
}

describe('the short walk of the perf check: the page side', () => {
  it('orders the short walk through the probe, and says which pet took it and when', () => {
    globalThis.window = { __myHomeWalk: { short: () => 'chili' } };
    const { id, at } = orderShortWalk();
    assert.equal(id, 'chili');
    assert.ok(Math.abs(at - performance.now()) < 1000);
  });

  it('orders nothing without the probe', () => {
    globalThis.window = {};
    assert.equal(orderShortWalk().id, undefined);
  });

  it('records every change of data-app-actors with the page clock, and stops when it is read', () => {
    const { state, set } = dom('still');
    traceActors();
    set('moving');
    set('still');
    const log = globalThis.window.__actorTrace.end();
    assert.deepEqual(
      log.map(({ value }) => value),
      ['still', 'moving', 'still'],
    );
    assert.ok(log.every(({ t }, index) => index === 0 || t >= log[index - 1].t));
    assert.equal(state.watchers.size, 0);
    assert.equal(globalThis.window.__actorTrace, undefined);
  });
});

describe('the short walk of the perf check: what the record says', () => {
  const log = [
    { t: 100, value: 'still' },
    { t: 900, value: 'moving' },
    { t: 950, value: 'still' },
    { t: 1300, value: 'moving' },
    { t: 7300, value: 'still' },
  ];

  it('times the walk from the order: the first move after it, and the first rest after that', () => {
    assert.deepEqual(walkOf(log, 1000), { reacted: 300, walked: 6300 });
  });

  it('has no time for a walk that did not set off, or did not end', () => {
    assert.equal(walkOf(log.slice(0, 3), 1000), undefined);
    assert.equal(walkOf(log.slice(0, 4), 1000), undefined);
    assert.equal(walkOf([], 0), undefined);
  });

  it('prints both clocks and the limit in one line', () => {
    assert.equal(
      walkLine('phone', { reacted: 300, walked: 6300 }, 6612.4),
      "walk   on a phone: the actor set off after 300 ms and was at rest 6300 ms after the order by the page's clock; the check waited 6612 ms of 90000 ms",
    );
    assert.match(
      walkLine('desktop', undefined, 90010),
      /was not seen to set off and rest .* 90010 ms/,
    );
  });
});

describe('the short walk of the perf check: its limit and its waits', () => {
  it('leaves the short walk more than twice the time of the slowest stretch measured', () => {
    assert.ok(ACTOR_WALK_MS >= 2 * ENGINE_SHORT_TRIP_MS * SLOWEST_STRETCH);
  });

  function page({ probe = true, walks = true } = {}) {
    const polled = [];
    const fake = {
      polled,
      async evaluate(run) {
        if (run === traceActors) return undefined;
        if (run === orderShortWalk) return { id: probe ? 'chili' : undefined, at: 1000 };
        return [
          { t: 1200, value: 'moving' },
          { t: 5200, value: 'still' },
        ];
      },
      async waitForFunction(_predicate, [, wanted], options) {
        polled.push({ wanted, ...options });
        if (!walks && wanted.includes('still')) throw new Error('Timeout');
      },
    };
    return fake;
  }

  const said = async (run) => {
    const lines = [];
    const log = console.log;
    console.log = (line) => lines.push(line);
    try {
      return {
        result: await run().then(
          (value) => ({ value }),
          (error) => ({ error }),
        ),
        lines,
      };
    } finally {
      console.log = log;
    }
  };

  it('polls both states on a timer, never on the frames of a page that may stall', async () => {
    const checks = [];
    const fake = page();
    const { result, lines } = await said(() =>
      shortWalk('phone', fake, (name, ok) => checks.push([name, ok])),
    );
    assert.equal(result.value, true);
    assert.deepEqual(
      fake.polled.map(({ wanted, polling, timeout }) => [wanted[0], polling, timeout > 0]),
      [
        ['moving', WALK_POLL_MS, true],
        ['still', WALK_POLL_MS, true],
      ],
    );
    assert.equal(fake.polled[1].timeout, ACTOR_WALK_MS);
    assert.deepEqual(
      checks.map(([, ok]) => ok),
      [true],
    );
    assert.match(lines[0], /set off after 200 ms and was at rest 4200 ms after the order/);
  });

  it('fails the check and waits for nothing when the page has no probe', async () => {
    const checks = [];
    const fake = page({ probe: false });
    const { result } = await said(() =>
      shortWalk('phone', fake, (name, ok) => checks.push([name, ok])),
    );
    assert.equal(result.value, false);
    assert.equal(fake.polled.length, 0);
    assert.deepEqual(
      checks.map(([, ok]) => ok),
      [false],
    );
  });

  it('prints what the page recorded even when the wait gives up', async () => {
    const fake = page({ walks: false });
    const { result, lines } = await said(() => shortWalk('phone', fake, () => {}));
    assert.match(result.error.message, /waited 90000 ms for the actor to be back at rest/);
    assert.match(lines[0], /^walk {3}on a phone: /);
  });
});
