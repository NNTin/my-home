import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import vm from 'node:vm';
import { parseShard, shardOf, weights } from './parts.mjs';
import { overLimit, partLimits, perfPlan, sharesLive, viewerPage } from './perf-plan.mjs';

const LIMITS = JSON.parse(readFileSync(new URL('perf-limits.json', import.meta.url), 'utf8'));
const MEASURED = {
  desktop: { median: 328.6, slowest: 434.4 },
  phone: { median: 258.0, slowest: 324.1 },
  reference: { median: 5.7, slowest: 15.1 },
};

function timers() {
  const set = [];
  return {
    set,
    live: () => set.filter((timer) => !timer.cleared),
    setTimer: (run, ms) => {
      const timer = { run, ms, cleared: false, unrefed: false };
      timer.unref = () => {
        timer.unrefed = true;
      };
      set.push(timer);
      return timer;
    },
    clearTimer: (timer) => {
      timer.cleared = true;
    },
  };
}

describe('the parts of the perf check and their time limits', () => {
  it('runs each device and then the reference, or the drag profile alone', () => {
    assert.deepEqual(perfPlan(['phone', 'desktop']), {
      dragOnly: false,
      parts: ['phone', 'desktop', 'reference', 'measure'],
    });
    assert.deepEqual(perfPlan(['phone']).parts, ['phone', 'reference', 'measure']);
    assert.deepEqual(perfPlan(['desktop'], ''), {
      dragOnly: false,
      parts: ['desktop', 'reference'],
    });
    assert.deepEqual(perfPlan(['phone', 'desktop'], 'drag'), {
      dragOnly: true,
      parts: ['phone', 'desktop'],
    });
    assert.throws(
      () => perfPlan(['phone'], 'drags'),
      /PERF_ONLY is 'drag' or not set, not 'drags'/,
    );
  });

  it('opens the live feed for the desktop alone, which shares into it: no other viewer draws its marker', () => {
    assert.deepEqual(
      ['phone', 'desktop'].filter((device) => sharesLive(device)),
      ['desktop'],
    );
  });

  it('gives each part its own limit and names the part that ran over, and what it was doing', () => {
    const clock = timers();
    const failed = [];
    const limits = partLimits(
      { desktop: 560, reference: 30 },
      { fail: (m) => failed.push(m), ...clock },
    );
    limits.next('desktop');
    assert.equal(clock.set[0].ms, 560_000);
    assert.equal(clock.set[0].unrefed, true);
    limits.doing('profiling a drag');
    limits.next('reference');
    assert.equal(clock.set[0].cleared, true);
    assert.deepEqual(
      clock.live().map((timer) => timer.ms),
      [30_000],
    );
    clock.set[1].run();
    assert.deepEqual(failed, [
      'the reference part of the perf check ran over its 30 s (perf-limits.json)',
    ]);
    limits.next('desktop');
    limits.doing('petting an actor');
    clock.set[2].run();
    assert.equal(
      failed[1],
      'the desktop part of the perf check ran over its 560 s while petting an actor (perf-limits.json)',
    );
    assert.equal(failed[1], overLimit('desktop', 560, 'petting an actor'));
  });

  it('leaves no limit running after the last part, or when stopped', () => {
    const clock = timers();
    const limits = partLimits({ phone: 440 }, { fail: () => {}, ...clock });
    limits.next('phone');
    limits.next(undefined);
    assert.deepEqual(clock.live(), []);
    limits.next('phone');
    limits.stop();
    limits.stop();
    assert.deepEqual(clock.live(), []);
  });

  it('refuses a part without a limit, and stretches a limit on a slow machine', () => {
    const clock = timers();
    const limits = partLimits({ phone: 440, zero: 0 }, { fail: () => {}, factor: 2.5, ...clock });
    assert.throws(() => limits.next('tablet'), /the part tablet has no time limit/);
    assert.throws(() => limits.next('zero'), /the part zero has no time limit/);
    limits.next('phone');
    assert.equal(clock.set[0].ms, 1_100_000);
  });

  it('has a limit for every part, 1.7 times what a usual runner takes and above the slowest run measured', () => {
    assert.deepEqual(
      Object.keys(LIMITS)
        .filter((key) => key !== '_about')
        .sort(),
      perfPlan(['phone', 'desktop']).parts.sort(),
    );
    for (const device of ['desktop', 'phone']) {
      const { median, slowest } = MEASURED[device];
      assert.equal(LIMITS[device], Math.ceil((median * 1.7) / 10) * 10, device);
      assert.ok(LIMITS[device] > slowest * 1.25, device);
    }
    assert.equal(LIMITS.reference, Math.ceil((MEASURED.reference.slowest * 1.7) / 10) * 10);
    assert.ok(LIMITS.measure >= 300 && LIMITS.measure <= LIMITS.phone);
  });

  it('gives each device a shard of its own whatever the weights, the desktop 1/2 with the committed ones', () => {
    const parts = ['phone', 'desktop'];
    const committed = weights('perf');
    assert.ok(committed('desktop') > committed('phone'));
    assert.deepEqual(shardOf(parts, parseShard('1/2'), committed), ['desktop']);
    assert.deepEqual(shardOf(parts, parseShard('2/2'), committed), ['phone']);
    const one = shardOf(parts, parseShard('1/2'), () => 1);
    const two = shardOf(parts, parseShard('2/2'), () => 1);
    assert.deepEqual([...one, ...two].sort(), ['desktop', 'phone']);
    assert.equal(one.length, 1);
  });
});

describe("the perf viewer's page", () => {
  it("fixes the date and leaves the frames and timers to Chrome, so a wait on a frame waits on the app's", async () => {
    const at = new Date('2026-06-15T11:00:00Z');
    const scripts = [];
    let clocked = false;
    const page = {
      get clock() {
        clocked = true;
        return { setFixedTime: async () => {}, install: async () => {} };
      },
    };
    const context = {
      addInitScript: async ({ content }) => void scripts.push(content),
      newPage: async () => page,
    };
    assert.equal(await viewerPage(context, at), page);
    assert.equal(clocked, false);
    const own = { requestAnimationFrame() {}, setTimeout() {}, performance: { now: () => 1 } };
    const window = vm.createContext({ self: { origin: 'https://home.example' }, ...own });
    for (const script of scripts) vm.runInContext(script, window);
    assert.equal(vm.runInContext('Date.now()', window), at.getTime());
    assert.equal(vm.runInContext('new Date().getTime()', window), at.getTime());
    assert.equal(vm.runInContext('new Date(0).getTime()', window), 0);
    for (const [name, value] of Object.entries(own)) assert.equal(window[name], value);
  });
});
