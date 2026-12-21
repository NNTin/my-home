import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { capture, mount } from './page.mjs';
import {
  checkedRequest,
  checkedView,
  createCapturer,
  createQueue,
  LIMITS,
  RenderProblem,
} from './render.mjs';

const VIEWER = '<!doctype html><html><head></head><body></body></html>';
const HOST = 'export function mountHost() {}';
const shot = (width = 640, height = 480) => ({ width, height, view: { kind: 'apartment' } });
const request = (shots = [shot()]) => ({
  viewer: VIEWER,
  host: HOST,
  scene: { contract: 1 },
  shots,
});
const pictureOf = ({ width, height }) => ({ mimeType: 'image/jpeg', data: 'AAAA', width, height });

function standInBrowser({
  phase = 'ready',
  opens = Promise.resolve(),
  stuck = false,
  says = [],
  creating = () => undefined,
} = {}) {
  const seen = {
    contexts: 0,
    closedContexts: 0,
    closed: 0,
    mounted: [],
    options: [],
    waits: [],
    open: new Set(),
  };
  const browser = new EventEmitter();
  browser.newContext = async (options) => {
    const index = seen.contexts;
    seen.contexts += 1;
    seen.options.push(options);
    await creating(index);
    seen.open.add(index);
    const listeners = {};
    const locator = {
      locator: () => locator,
      and: () => locator,
      waitFor: () => opens,
      getAttribute: async () => phase,
      innerText: async () => 'This viewer is outdated\nRefresh the app',
    };
    const page = {
      on: (name, listener) => void (listeners[name] = listener),
      setContent: async () => {},
      addScriptTag: async () => {},
      waitForFunction: async () => {},
      frameLocator: () => locator,
      evaluate: async (run, argument) => {
        if (run === mount) return void seen.mounted.push(argument);
        assert.equal(run, capture);
        if (stuck) return new Promise(() => {});
        for (const text of says) listeners.console({ type: () => 'error', text: () => text });
        return pictureOf(argument);
      },
    };
    return {
      newPage: async () => page,
      route: async () => {},
      setDefaultTimeout: (ms) => void seen.waits.push(['wait', ms]),
      setDefaultNavigationTimeout: (ms) => void seen.waits.push(['navigation', ms]),
      close: async () => {
        seen.closedContexts += 1;
        seen.open.delete(index);
      },
    };
  };
  browser.close = async () => {
    seen.closed += 1;
    browser.emit('disconnected');
  };
  return { browser, seen };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));
const moved = () => ({ ...request(), scene: { contract: 1, moved: true } });

const problem = (kind) => (error) => error instanceof RenderProblem && error.kind === kind;

test('a request needs the viewer, the host page, a scene and one to four shots of a fair size', () => {
  assert.deepEqual(checkedRequest({ ...request(), more: 1 }), request());
  const refused = [
    null,
    'text',
    { ...request(), viewer: 'no page' },
    { ...request(), viewer: 5 },
    { ...request(), host: 'no host' },
    { ...request(), scene: null },
    { ...request(), shots: [] },
    { ...request(), shots: Array(LIMITS.shots + 1).fill(shot()) },
    { ...request(), shots: 'all' },
    request([shot(63, 480)]),
    request([shot(640, 1025)]),
    request([shot(640.5, 480)]),
    request([null]),
  ];
  for (const body of refused) {
    assert.throws(
      () => checkedRequest(body),
      problem('invalid'),
      JSON.stringify(body)?.slice(0, 80),
    );
  }
});

test('a warm-up needs the viewer, the host page and a scene, and no shot', () => {
  const view = { viewer: VIEWER, host: HOST, scene: { contract: 1 } };
  assert.deepEqual(checkedView({ ...view, more: 1 }), view);
  assert.deepEqual(checkedView(request()), view);
  for (const body of [
    null,
    { ...view, viewer: 'no page' },
    { ...view, host: '' },
    { ...view, scene: null },
  ]) {
    assert.throws(() => checkedView(body), problem('invalid'));
  }
  assert.ok(LIMITS.openMs > LIMITS.waitMs && LIMITS.waitMs > LIMITS.timeoutMs);
});

test('the queue runs one capture at a time, in order, and goes on after a failure', async () => {
  const queue = createQueue({ waiting: 3 });
  const order = [];
  let running = 0;
  const task = (name, fails) => async () => {
    running += 1;
    assert.equal(running, 1);
    await new Promise((resolve) => setImmediate(resolve));
    order.push(name);
    running -= 1;
    if (fails) throw new Error(name);
    return name;
  };
  const all = [queue.run(task('a')), queue.run(task('b', true)), queue.run(task('c'))];
  assert.equal(queue.size, 3);
  const settled = await Promise.allSettled(all);
  assert.deepEqual(
    settled.map((s) => s.status),
    ['fulfilled', 'rejected', 'fulfilled'],
  );
  assert.deepEqual(order, ['a', 'b', 'c']);
  assert.equal(queue.size, 0);
  assert.equal(await queue.run(task('d')), 'd');
});

test('the queue refuses a capture when three are waiting', async () => {
  const queue = createQueue({ waiting: 3 });
  let release;
  const held = queue.run(() => new Promise((resolve) => (release = resolve)));
  const waiting = [1, 2, 3].map((n) => queue.run(async () => n));
  await assert.rejects(
    queue.run(async () => 5),
    problem('busy'),
  );
  release('first');
  assert.equal(await held, 'first');
  assert.deepEqual(await Promise.all(waiting), [1, 2, 3]);
});

test('a capture mounts the viewer with the scene offline and answers a picture for each shot', async () => {
  const { browser, seen } = standInBrowser();
  let launched = 0;
  const capturer = createCapturer({ launch: async () => (launched += 1) && browser });
  const shots = [shot(), shot(512, 384)];
  assert.deepEqual(await capturer.shots(request(shots)), shots.map(pictureOf));
  assert.deepEqual(seen.options, [{ viewport: { width: 1024, height: 768 }, offline: true }]);
  assert.deepEqual(seen.mounted, [{ html: VIEWER, scene: { contract: 1 }, height: 768 }]);
  await capturer.close();
  assert.equal(seen.closed, 1);
});

test('the same viewer and scene are drawn once; another scene or viewer gets a new page', async () => {
  const { browser, seen } = standInBrowser();
  let launched = 0;
  const capturer = createCapturer({ launch: async () => (launched += 1) && browser });
  await capturer.shots(request());
  await capturer.shots(request([shot(512, 384)]));
  assert.deepEqual([launched, seen.contexts, seen.closedContexts], [1, 1, 0]);
  await capturer.shots({ ...request(), scene: { contract: 1, moved: true } });
  assert.deepEqual([launched, seen.contexts, seen.closedContexts], [1, 2, 1]);
  await capturer.shots({ ...request(), scene: { contract: 1, moved: true }, viewer: `${VIEWER} ` });
  assert.deepEqual([launched, seen.contexts, seen.closedContexts, seen.closed], [1, 3, 2, 0]);
  assert.equal(seen.mounted.length, 3);
  await capturer.close();
});

test('the browser is closed after a time without a capture, and started again for the next', async () => {
  const first = standInBrowser();
  const second = standInBrowser();
  const browsers = [first.browser, second.browser];
  const capturer = createCapturer({ launch: async () => browsers.shift(), idleMs: 15 });
  await capturer.shots(request());
  assert.equal(first.seen.closed, 0);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(first.seen.closed, 1);
  await capturer.shots(request());
  assert.equal(second.seen.contexts, 1);
  await capturer.close();
});

test('a view that shows a problem, logs an error or asks the network fails the capture', async () => {
  const outdated = standInBrowser({ phase: 'problem' });
  await assert.rejects(
    createCapturer({ launch: async () => outdated.browser }).shots(request()),
    (error) => problem('view')(error) && /This viewer is outdated$/.test(error.message),
  );
  assert.deepEqual([outdated.seen.closedContexts, outdated.seen.closed], [1, 0]);
  assert.equal(outdated.seen.contexts, 1);
  const noisy = standInBrowser({ says: ['WebGL context lost'] });
  await assert.rejects(
    createCapturer({ launch: async () => noisy.browser }).shots(request()),
    (error) => problem('view')(error) && error.message.includes('WebGL context lost'),
  );
});

test('a capture over its time fails, closes the browser and the next one starts a new browser', async () => {
  const stuck = standInBrowser({ stuck: true });
  const fine = standInBrowser();
  const browsers = [stuck.browser, fine.browser];
  const capturer = createCapturer({ launch: async () => browsers.shift(), timeoutMs: 20 });
  await assert.rejects(capturer.shots(request()), problem('timeout'));
  assert.equal(stuck.seen.closed, 1);
  assert.equal((await capturer.shots(request())).length, 1);
  assert.equal(browsers.length, 0);
  await capturer.close();
});

test('a view that is slow to open says it is starting, goes on opening, and the next call finds it open', async () => {
  let open;
  const slow = standInBrowser({ opens: new Promise((resolve) => (open = resolve)) });
  let launched = 0;
  const capturer = createCapturer({
    launch: async () => (launched += 1) && slow.browser,
    waitMs: 20,
  });
  await assert.rejects(
    capturer.shots(request()),
    (error) => problem('starting')(error) && error.message === 'The view is still starting',
  );
  await assert.rejects(capturer.shots(request()), problem('starting'));
  assert.deepEqual(
    [launched, slow.seen.contexts, slow.seen.closedContexts, slow.seen.closed],
    [1, 1, 0, 0],
  );
  open();
  assert.deepEqual(await capturer.shots(request()), [pictureOf(shot())]);
  assert.deepEqual([launched, slow.seen.contexts, slow.seen.closed], [1, 1, 0]);
  await capturer.close();
});

test("the time to open is the only limit on opening: the browser's own waits have none", async () => {
  const { browser, seen } = standInBrowser();
  const capturer = createCapturer({ launch: async () => browser });
  await capturer.shots(request());
  assert.deepEqual(seen.waits, [
    ['wait', 0],
    ['navigation', 0],
  ]);
  await capturer.shots({ ...request(), scene: { contract: 1, moved: true } });
  assert.equal(seen.waits.length, 4);
  await capturer.close();
});

test('a view that never opens is given up after its own, longer time, with its browser', async () => {
  const never = standInBrowser({ opens: new Promise(() => {}) });
  const fine = standInBrowser();
  const browsers = [never.browser, fine.browser];
  const capturer = createCapturer({
    launch: async () => browsers.shift(),
    waitMs: 500,
    openMs: 30,
  });
  await assert.rejects(
    capturer.shots(request()),
    (error) => problem('timeout')(error) && /did not open within/.test(error.message),
  );
  assert.equal(never.seen.closed, 1);
  assert.equal((await capturer.shots(request())).length, 1);
  await capturer.close();
});

test('a warm-up opens the view without a picture, and the capture that follows uses it', async () => {
  let open;
  const { browser, seen } = standInBrowser({ opens: new Promise((resolve) => (open = resolve)) });
  let launched = 0;
  const capturer = createCapturer({ launch: async () => (launched += 1) && browser });
  assert.equal(capturer.warm(request()), undefined);
  capturer.warm(request());
  const taking = capturer.shots(request());
  open();
  assert.equal((await taking).length, 1);
  assert.deepEqual(
    [launched, seen.contexts, seen.mounted.length, seen.closedContexts],
    [1, 1, 1, 0],
  );
  capturer.warm({ ...request(), scene: { contract: 1, moved: true } });
  assert.equal(
    (await capturer.shots({ ...request(), scene: { contract: 1, moved: true } })).length,
    1,
  );
  assert.deepEqual([launched, seen.contexts, seen.closedContexts], [1, 2, 1]);
  await capturer.close();
});

test('a warm-up of a view that shows a problem leaves nothing behind', async () => {
  const outdated = standInBrowser({ phase: 'problem' });
  const capturer = createCapturer({ launch: async () => outdated.browser });
  capturer.warm(request());
  await new Promise((resolve) => setImmediate(resolve));
  await assert.rejects(capturer.shots(request()), problem('view'));
  assert.equal(outdated.seen.closed, 0);
  await capturer.close();
});

test('a browser that does not start, or that went away, is started again', async () => {
  const { browser } = standInBrowser();
  const again = standInBrowser();
  let calls = 0;
  const capturer = createCapturer({
    launch: async () => {
      calls += 1;
      if (calls === 1) throw new Error('no browser\nat somewhere');
      return calls === 2 ? browser : again.browser;
    },
  });
  await assert.rejects(
    capturer.shots(request()),
    (error) => problem('view')(error) && error.message === 'The view failed: no browser',
  );
  assert.equal((await capturer.shots(request())).length, 1);
  browser.emit('disconnected');
  assert.equal((await capturer.shots(request())).length, 1);
  assert.deepEqual([calls, again.seen.contexts], [3, 1]);
  await capturer.close();
});

test('a view replaced while its context is made closes that context when it comes, in either order', async () => {
  for (const aFirst of [false, true]) {
    const made = [Promise.withResolvers(), Promise.withResolvers()];
    const { browser, seen } = standInBrowser({ creating: (index) => made[index].promise });
    const capturer = createCapturer({ launch: async () => browser });
    capturer.warm(request());
    await settle();
    capturer.warm(moved());
    await settle();
    const [first, second] = aFirst ? made : [made[1], made[0]];
    first.resolve();
    await settle();
    second.resolve();
    await settle();
    assert.deepEqual([...seen.open], [1], aFirst ? 'A first' : 'B first');
    assert.deepEqual(await capturer.shots(moved()), [pictureOf(shot())]);
    assert.deepEqual(
      seen.mounted.map(({ scene }) => scene),
      [moved().scene],
    );
    assert.deepEqual([seen.contexts, seen.closed], [2, 0]);
    await capturer.close();
  }
});

test('a replaced view that fails late leaves the new view usable and no rejection unhandled', async () => {
  const unhandled = [];
  const listen = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', listen);
  try {
    for (const aFirst of [false, true]) {
      const made = [Promise.withResolvers(), Promise.withResolvers()];
      const { browser, seen } = standInBrowser({ creating: (index) => made[index].promise });
      const capturer = createCapturer({ launch: async () => browser });
      capturer.warm(request());
      await settle();
      capturer.warm(moved());
      await settle();
      if (aFirst) made[0].reject(new Error('context lost'));
      made[1].resolve();
      await settle();
      if (!aFirst) made[0].reject(new Error('context lost'));
      await settle();
      await settle();
      assert.deepEqual(await capturer.shots(moved()), [pictureOf(shot())]);
      assert.deepEqual([[...seen.open], seen.closed], [[1], 0]);
      await capturer.close();
    }
  } finally {
    process.off('unhandledRejection', listen);
  }
  assert.deepEqual(unhandled, []);
});

test('two warm-ups of one scene share the context being made, and the capture waiting for it uses it', async () => {
  const made = Promise.withResolvers();
  const { browser, seen } = standInBrowser({ creating: () => made.promise });
  let launched = 0;
  const capturer = createCapturer({ launch: async () => (launched += 1) && browser });
  capturer.warm(request());
  await settle();
  capturer.warm(request());
  const taking = capturer.shots(request());
  await settle();
  made.resolve();
  assert.deepEqual(await taking, [pictureOf(shot())]);
  assert.deepEqual([launched, seen.contexts, [...seen.open], seen.mounted.length], [1, 1, [0], 1]);
  await capturer.close();
});

test('closing while a view opens leaves no context or browser behind, and the next capture starts anew', async () => {
  for (const when of ['before the browser is asked', 'while the context is made']) {
    const made = Promise.withResolvers();
    const browsers = [];
    const capturer = createCapturer({
      launch: async () => {
        const standIn = standInBrowser({
          creating: browsers.length === 0 ? () => made.promise : undefined,
        });
        browsers.push(standIn);
        return standIn.browser;
      },
    });
    capturer.warm(request());
    if (when === 'while the context is made') await settle();
    const closing = capturer.close();
    made.resolve();
    await closing;
    await settle();
    for (const { seen } of browsers) {
      assert.deepEqual([[...seen.open], seen.closed], [[], 1], when);
    }
    const before = browsers.length;
    assert.deepEqual(await capturer.shots(request()), [pictureOf(shot())]);
    assert.equal(browsers.length, before + 1, when);
    assert.deepEqual([...browsers.at(-1).seen.open], [0], when);
    await capturer.close();
  }
});
