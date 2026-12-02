import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { capture, mount } from './page.mjs';
import { checkedRequest, createCapturer, createQueue, LIMITS, RenderProblem } from './render.mjs';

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

function standInBrowser({ phase = 'ready', hangs = false, says = [] } = {}) {
  const seen = { contexts: 0, closedContexts: 0, closed: 0, mounted: [], options: [] };
  const browser = new EventEmitter();
  browser.newContext = async (options) => {
    seen.contexts += 1;
    seen.options.push(options);
    const listeners = {};
    const locator = {
      locator: () => locator,
      and: () => locator,
      waitFor: () => (hangs ? new Promise(() => {}) : Promise.resolve()),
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
        for (const text of says) listeners.console({ type: () => 'error', text: () => text });
        return pictureOf(argument);
      },
    };
    return {
      newPage: async () => page,
      route: async () => {},
      close: async () => void (seen.closedContexts += 1),
    };
  };
  browser.close = async () => {
    seen.closed += 1;
    browser.emit('disconnected');
  };
  return { browser, seen };
}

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
  const stuck = standInBrowser({ hangs: true });
  const fine = standInBrowser();
  const browsers = [stuck.browser, fine.browser];
  const capturer = createCapturer({ launch: async () => browsers.shift(), timeoutMs: 20 });
  await assert.rejects(capturer.shots(request()), problem('timeout'));
  assert.equal(stuck.seen.closed, 1);
  assert.equal((await capturer.shots(request())).length, 1);
  assert.equal(browsers.length, 0);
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
