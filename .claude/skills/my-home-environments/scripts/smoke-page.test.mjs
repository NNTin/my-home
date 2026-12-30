import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { mobilePage, openPhonePanel, traceStates } from './smoke-page.mjs';

describe('the pages of the mobile check', () => {
  it("fixes the date and leaves the frames and timers to Chrome, so a tap's wait for a stable target waits on the app's frames", async () => {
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
    assert.equal(await mobilePage(context, at), page);
    assert.equal(clocked, false);
    const own = { requestAnimationFrame() {}, setTimeout() {}, performance: { now: () => 1 } };
    const window = vm.createContext({ self: { origin: 'https://home.example' }, ...own });
    for (const script of scripts) vm.runInContext(script, window);
    assert.equal(vm.runInContext('Date.now()', window), at.getTime());
    assert.equal(vm.runInContext('new Date().getTime()', window), at.getTime());
    assert.equal(vm.runInContext('new Date(0).getTime()', window), 0);
    for (const [name, value] of Object.entries(own)) assert.equal(window[name], value);
  });

  it('keeps each event of a tap and whether its click reached the window, so a click stopped on the way shows', () => {
    const listeners = { document: [], window: [] };
    const on = (where) => (type, listener, options) =>
      listeners[where].push({ type, listener, capture: options?.capture === true });
    class Element {
      constructor(tagName, label) {
        this.tagName = tagName;
        this.label = label;
      }
      getAttribute(name) {
        return name === 'label' ? this.label : null;
      }
    }
    let now = 0;
    const window = vm.createContext({
      Element,
      MutationObserver: class {
        observe() {}
      },
      PerformanceObserver: class {
        observe() {
          throw new Error('no long animation frames here');
        }
      },
      performance: { now: () => now },
      document: { addEventListener: on('document') },
      addEventListener: on('window'),
    });
    window.window = window;
    vm.runInContext(`(${traceStates})()`, window);
    const tools = new Element('SAKUGA-ICON-BUTTON', 'Tools');
    const taps = () => JSON.parse(JSON.stringify(window.__taps));
    const dispatch = (type, { stopped = false } = {}) => {
      const event = { type, composedPath: () => [tools] };
      for (const { listener } of listeners.document.filter((l) => l.type === type && l.capture))
        listener(event);
      if (stopped) return;
      for (const { listener } of listeners.window.filter((l) => l.type === type && !l.capture))
        listener(event);
    };
    for (const [t, type, options] of [
      [10, 'pointerdown'],
      [20, 'pointerup'],
      [30, 'click', { stopped: true }],
    ]) {
      now = t;
      dispatch(type, options);
    }
    assert.deepEqual(
      taps().map(({ t, type, on: label }) => [t, type, label]),
      [
        [10, 'pointerdown', 'Tools'],
        [20, 'pointerup', 'Tools'],
        [30, 'click', 'Tools'],
      ],
    );
    now = 40;
    dispatch('click');
    assert.deepEqual(
      taps()
        .slice(-2)
        .map(({ type }) => type),
      ['click', 'click reached the window'],
    );
    assert.equal(window.__longFrames, undefined);
  });

  it('taps a button in Tools only once the panel has sprung open and come to rest', async () => {
    const steps = [];
    const spring = ['translateY(40px)', 'translateY(3px)', ''];
    const panel = { style: { transform: spring[0] } };
    globalThis.document = { querySelector: () => panel };
    const page = {
      getByRole: (role, { name }) =>
        role === 'button'
          ? { tap: async () => void steps.push(`tap ${name}`) }
          : {
              waitFor: async () => void steps.push('Tools shown'),
              getByRole: (_role, { name: inside }) => ({
                tap: async () => void steps.push(`tap ${inside} at ${panel.style.transform}`),
              }),
            },
      waitForFunction: async (predicate, label) => {
        for (const transform of spring) {
          panel.style.transform = transform;
          if (predicate(label)) return void steps.push(`${label} at rest`);
        }
        throw new Error('never at rest');
      },
    };
    try {
      await openPhonePanel(page, 'Scene clock, 13:00, Live', { rest: false });
    } finally {
      delete globalThis.document;
    }
    assert.deepEqual(steps, [
      'tap Tools',
      'Tools shown',
      'Tools at rest',
      'tap Scene clock, 13:00, Live at ',
    ]);
  });

  it('opens a button in Tools only through openPhonePanel, which waits for the panel to rest', async () => {
    const source = await readFile(new URL('./mobile-smoke.mjs', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /getByRole\('region', \{ name: 'Tools'/);
  });
});
