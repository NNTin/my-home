import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import vm from 'node:vm';
import { mobilePage } from './smoke-page.mjs';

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
});
